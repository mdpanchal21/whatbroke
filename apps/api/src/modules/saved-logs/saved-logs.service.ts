import { and, asc, desc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm'
import { FIRST_READ, type Cursor, type LogChunk } from '../../aws/log-output.js'
import type { Database } from '../../database/database.js'
import { awsConnections, problems, savedLogLines, savedLogPositions, servers } from '../../database/schema.js'
import { detectProblems } from '../problems/detect-problems.js'
import { deleteOldProblems, deleteProblems, recordProblems, trimProblems } from '../problems/problems.service.js'
import { describeRotation, describeSkip } from '../servers/log-streams.js'
import { hideSecrets } from './hide-secrets.js'
import type { SavedLogQuery } from './saved-logs.validation.js'

export const KEEP_DAYS = 7
export const MAX_BYTES_PER_SERVER = 20 * 1024 * 1024

const PAGE_LINES = 200
const TRIM_EVERY_CHARS = 1_000_000

/** Saved lines belong to the connection, not the server row, so they survive when a server is deleted in AWS. */
export type Source = { userId: string; connectionId: string; instanceId: string; documentName: string | null }
export type SavedLogsService = ReturnType<typeof createSavedLogsService>

/** Lets the background worker read this connection's servers right away. */
const readSoon = async (db: Pick<Database, 'update'>, connectionId: string) => {
  await db
    .update(servers)
    .set({ nextSaveAt: sql`now()`, lastSaveAt: null, saveFailures: 0, saveError: null })
    .where(eq(servers.connectionId, connectionId))
}

type Command = Pick<typeof awsConnections.$inferSelect, 'roleArn' | 'documentName' | 'logPath'>

/**
 * A connection got a code. With a new log path, reading starts at the end of that log, and the lines saved so far stay.
 * With the same path, for example after an update of the read command, saving goes on where it stopped.
 * Runs in the transaction that saves the code, so the worker never uses an old position in the new log.
 */
export async function startFresh(
  tx: Pick<Database, 'selectDistinct' | 'insert' | 'update' | 'delete'>,
  before: Command & { id: string; userId: string; saveLogs: boolean },
  now: Command,
) {
  const { id: connectionId, userId } = before
  await readSoon(tx, connectionId)
  if (before.logPath === now.logPath) return
  await tx.delete(savedLogPositions).where(eq(savedLogPositions.connectionId, connectionId))
  if (!before.saveLogs || !before.logPath) return
  const saved = await tx
    .selectDistinct({ instanceId: savedLogLines.instanceId })
    .from(savedLogLines)
    .where(eq(savedLogLines.connectionId, connectionId))
  const text = `The log file was changed to ${now.logPath}`
  if (saved.length > 0) {
    await tx
      .insert(savedLogLines)
      .values(saved.map(({ instanceId }) => ({ userId, connectionId, instanceId, text, notice: true })))
  }
}

export function createSavedLogsService(db: Database, { maxBytes = MAX_BYTES_PER_SERVER, trimEvery = TRIM_EVERY_CHARS } = {}) {
  const sinceTrim = new Map<string, number>()

  const linesOf = ({ connectionId, instanceId }: Omit<Source, 'documentName'>) =>
    and(eq(savedLogLines.connectionId, connectionId), eq(savedLogLines.instanceId, instanceId))
  const positionOf = ({ connectionId, instanceId }: Omit<Source, 'documentName'>) =>
    and(eq(savedLogPositions.connectionId, connectionId), eq(savedLogPositions.instanceId, instanceId))

  /**
   * Saves the lines and moves the position together, so a crash never loses or repeats a line. Saves nothing if the
   * switch was turned off, the log path changed, or another process already saved this part, while we were reading.
   */
  const store = (source: Source, from: Cursor | undefined, { lines, cursor, skippedBytes, rotated }: LogChunk) =>
    db.transaction(async (tx) => {
      const { userId, connectionId, instanceId, documentName } = source
      const owner = { userId, connectionId, instanceId }
      const [connection] = await tx
        .select({ saveLogs: awsConnections.saveLogs, documentName: awsConnections.documentName })
        .from(awsConnections)
        .where(and(eq(awsConnections.id, connectionId), eq(awsConnections.userId, userId)))
        .for('share') // turning the switch off waits until we are done, then deletes these lines too
      if (!connection?.saveLogs || connection.documentName !== documentName) return

      if (!from) {
        // The first read only finds the end of the log: lines from before the switch was turned on are not copied.
        await tx
          .insert(savedLogPositions)
          .values({ ...owner, ...cursor })
          .onConflictDoNothing()
        return
      }
      const [position] = await tx
        .select({ openError: savedLogPositions.openError })
        .from(savedLogPositions)
        .where(and(positionOf(source), eq(savedLogPositions.inode, from.inode), eq(savedLogPositions.offset, from.offset)))
        .for('update')
      if (!position) return

      const safeLines = lines.map(hideSecrets)
      const rows = [
        ...(rotated ? [{ ...owner, text: describeRotation, notice: true }] : []),
        ...(skippedBytes > 0 ? [{ ...owner, text: describeSkip(skippedBytes), notice: true }] : []),
        ...safeLines.map((text) => ({ ...owner, text })),
      ]
      // In parts, because PostgreSQL allows 65,535 values in one query.
      for (let i = 0; i < rows.length; i += 5_000) await tx.insert(savedLogLines).values(rows.slice(i, i + 5_000))

      // An error at the end of the last read continues here, unless something is missing in between.
      const openLines = position.openError?.split('\n') ?? []
      const gap = rotated || skippedBytes > 0
      const before = gap ? detectProblems(openLines, true).problems : []
      // Nothing new since the last read means that the error is complete.
      const now = detectProblems(gap ? safeLines : [...openLines, ...safeLines], lines.length === 0)
      await recordProblems(tx, owner, [...before, ...now.problems])
      await tx
        .update(savedLogPositions)
        .set({ ...cursor, openError: now.open.length > 0 ? now.open.join('\n') : null })
        .where(positionOf(source))
    })

  /** Deletes the oldest lines and problems of a server that has more than the limit. */
  const trim = async (source: Source) => {
    const sized = db
      .select({
        id: savedLogLines.id,
        total: sql<number>`sum(octet_length(${savedLogLines.text}) + 1) OVER (ORDER BY ${savedLogLines.id} DESC)`.as('total'),
      })
      .from(savedLogLines)
      .where(linesOf(source))
      .as('sized')
    const [tooOld] = await db
      .select({ id: sized.id })
      .from(sized)
      .where(sql`${sized.total} > ${maxBytes}`)
      .orderBy(desc(sized.id))
      .limit(1)
    await trimProblems(db, source)
    if (tooOld) await db.delete(savedLogLines).where(and(linesOf(source), sql`${savedLogLines.id} <= ${tooOld.id}`))
  }

  return {
    /** Saves what is new in this server's log. Returns how much that was, in characters. */
    async save(source: Source, read: (cursor: Cursor) => Promise<LogChunk>) {
      const [position] = await db
        .select({ inode: savedLogPositions.inode, offset: savedLogPositions.offset })
        .from(savedLogPositions)
        .where(positionOf(source))
      const chunk = await read(position ?? FIRST_READ)
      await store(source, position, chunk)
      const size = position ? chunk.lines.reduce((sum, line) => sum + line.length, 0) : 0

      const key = `${source.connectionId}|${source.instanceId}`
      const unchecked = (sinceTrim.get(key) ?? Infinity) + size
      if (unchecked >= trimEvery) await trim(source)
      sinceTrim.set(key, unchecked >= trimEvery ? 0 : unchecked)
      return size
    },

    /** Turns saving on or off for one connection. Off needs a decision about the lines saved so far. */
    async setSaving(
      { id, userId }: { id: string; userId: string },
      choice: { enabled: true } | { enabled: false; keep: boolean },
    ) {
      await db.transaction(async (tx) => {
        await tx
          .update(awsConnections)
          .set({ saveLogs: choice.enabled })
          .where(and(eq(awsConnections.id, id), eq(awsConnections.userId, userId)))
        if (choice.enabled) return readSoon(tx, id)
        // Forgotten, so that turning it on later doesn't copy lines written while it was off.
        await tx.delete(savedLogPositions).where(eq(savedLogPositions.connectionId, id))
        if (choice.keep) return
        await tx.delete(savedLogLines).where(eq(savedLogLines.connectionId, id))
        await tx.delete(problems).where(eq(problems.connectionId, id))
      })
    },

    /** One page of a server's saved lines, oldest first. The newest page comes first; `before` asks for the one above it. */
    async read(server: Omit<Source, 'documentName'>, { search, hours, before }: SavedLogQuery) {
      const found = await db
        .select({
          id: savedLogLines.id,
          text: savedLogLines.text,
          notice: savedLogLines.notice,
          savedAt: savedLogLines.savedAt,
        })
        .from(savedLogLines)
        .where(
          and(
            linesOf(server),
            eq(savedLogLines.userId, server.userId),
            before ? lt(savedLogLines.id, before) : undefined,
            hours ? gte(savedLogLines.savedAt, sql`now() - make_interval(hours => ${hours})`) : undefined,
            // Not LIKE, so that % and _ are ordinary characters.
            search ? sql`strpos(lower(${savedLogLines.text}), lower(${search})) > 0 AND NOT ${savedLogLines.notice}` : undefined,
          ),
        )
        .orderBy(desc(savedLogLines.id))
        .limit(PAGE_LINES + 1) // one extra, to know if there is more
      return { lines: found.slice(0, PAGE_LINES).reverse(), hasOlder: found.length > PAGE_LINES }
    },

    /** Deletes what is saved for one server, and the problems found in it. Saving itself goes on if it is turned on. */
    async clear(server: Omit<Source, 'documentName'>) {
      await db.transaction(async (tx) => {
        await tx.update(savedLogPositions).set({ openError: null }).where(positionOf(server))
        await tx.delete(savedLogLines).where(and(linesOf(server), eq(savedLogLines.userId, server.userId)))
        await deleteProblems(tx, server)
      })
    },

    /** What the connection page shows about saving. */
    async status(connectionId: string) {
      const [reads] = await db
        // Counted by the database, so a wrong clock on the user's computer doesn't matter.
        .select({ secondsAgo: sql<number | null>`extract(epoch FROM now() - max(${servers.lastSaveAt}))::int` })
        .from(servers)
        .where(eq(servers.connectionId, connectionId))
      const problems = await db
        .select({ instanceId: servers.instanceId, name: servers.name, message: sql<string>`${servers.saveError}` })
        .from(servers)
        .where(and(eq(servers.connectionId, connectionId), servers.online, isNotNull(servers.saveError)))
        .orderBy(asc(servers.name), asc(servers.instanceId))
      const lines = await db.$count(savedLogLines, eq(savedLogLines.connectionId, connectionId))
      return { lines, secondsSinceRead: reads?.secondsAgo ?? null, problems }
    },
  }
}

/** Lines are deleted some days after they were saved, and problems when they were not seen for as long. */
export async function deleteExpired(db: Database) {
  await db.delete(savedLogLines).where(lt(savedLogLines.savedAt, sql`now() - make_interval(days => ${KEEP_DAYS})`))
  await deleteOldProblems(db, KEEP_DAYS)
}
