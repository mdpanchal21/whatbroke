import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { FIRST_READ, type Cursor, type LogChunk } from '../../aws/log-output.js'
import type { Database } from '../../database/database.js'
import { awsConnections, savedLogLines, savedLogPositions } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import { describeRotation, describeSkip } from '../servers/log-streams.js'
import { hideSecrets } from './hide-secrets.js'

export const KEEP_DAYS = 7
export const MAX_BYTES_PER_SERVER = 20 * 1024 * 1024

// A quiet log is read again after 10 seconds. A busy one sooner, because one read returns at most 20,000 bytes.
const QUIET_MS = 10_000
const BUSY_MS = 2_500
const BUSY_CHARS = 5_000
const SLOW_DOWN_MS = 60_000
const TRIM_EVERY_CHARS = 1_000_000

/** Saved lines belong to the connection, not the server row, so they survive when a server is deleted in AWS. */
export type Source = { userId: string; connectionId: string; instanceId: string }
export type SavedLogsService = ReturnType<typeof createSavedLogsService>

export function createSavedLogsService(
  db: Database,
  { now = Date.now, maxBytes = MAX_BYTES_PER_SERVER, trimEvery = TRIM_EVERY_CHARS } = {},
) {
  const nextRead = new Map<string, number>()
  const sinceTrim = new Map<string, number>()

  const linesOf = ({ connectionId, instanceId }: Source) =>
    and(eq(savedLogLines.connectionId, connectionId), eq(savedLogLines.instanceId, instanceId))
  const positionOf = ({ connectionId, instanceId }: Source) =>
    and(eq(savedLogPositions.connectionId, connectionId), eq(savedLogPositions.instanceId, instanceId))

  /**
   * Saves the lines and moves the position together, so a crash never loses or repeats a line. Saves nothing if the
   * switch was turned off, or another process already saved this part, while we were reading.
   */
  const store = (source: Source, from: Cursor | undefined, { lines, cursor, skippedBytes, rotated }: LogChunk) =>
    db.transaction(async (tx) => {
      const [connection] = await tx
        .select({ saveLogs: awsConnections.saveLogs })
        .from(awsConnections)
        .where(and(eq(awsConnections.id, source.connectionId), eq(awsConnections.userId, source.userId)))
        .for('share') // turning the switch off waits until we are done, then deletes these lines too
      if (!connection?.saveLogs) return

      if (!from) {
        // The first read only finds the end of the log: lines from before the switch was turned on are not copied.
        await tx
          .insert(savedLogPositions)
          .values({ ...source, ...cursor })
          .onConflictDoNothing()
        return
      }
      const moved = await tx
        .update(savedLogPositions)
        .set(cursor)
        .where(and(positionOf(source), eq(savedLogPositions.inode, from.inode), eq(savedLogPositions.offset, from.offset)))
      if (moved.rowCount !== 1) return

      const rows = [
        ...(rotated ? [{ ...source, text: describeRotation, notice: true }] : []),
        ...(skippedBytes > 0 ? [{ ...source, text: describeSkip(skippedBytes), notice: true }] : []),
        ...lines.map((line) => ({ ...source, text: hideSecrets(line) })),
      ]
      // In parts, because PostgreSQL allows 65,535 values in one query.
      for (let i = 0; i < rows.length; i += 5_000) await tx.insert(savedLogLines).values(rows.slice(i, i + 5_000))
    })

  /** Deletes the oldest lines of a server that has more than the limit. */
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
    if (tooOld) await db.delete(savedLogLines).where(and(linesOf(source), sql`${savedLogLines.id} <= ${tooOld.id}`))
  }

  return {
    /** Saves what is new in this server's log, unless that was done a moment ago. */
    async save(source: Source, read: (cursor: Cursor) => Promise<LogChunk>) {
      const key = `${source.connectionId}|${source.instanceId}`
      if (now() < (nextRead.get(key) ?? 0)) return
      nextRead.set(key, now() + SLOW_DOWN_MS) // also stops a second read from starting while this one runs
      let wait = QUIET_MS
      try {
        const [position] = await db
          .select({ inode: savedLogPositions.inode, offset: savedLogPositions.offset })
          .from(savedLogPositions)
          .where(positionOf(source))
        const chunk = await read(position ?? FIRST_READ)
        await store(source, position, chunk)
        const size = chunk.lines.reduce((sum, line) => sum + line.length, 0)
        if (size > BUSY_CHARS) wait = BUSY_MS

        const unchecked = (sinceTrim.get(key) ?? Infinity) + size
        if (unchecked >= trimEvery) await trim(source)
        sinceTrim.set(key, unchecked >= trimEvery ? 0 : unchecked)
      } catch (err) {
        if (err instanceof UserError && err.status === 429) wait = SLOW_DOWN_MS
        throw err
      } finally {
        nextRead.set(key, now() + wait)
      }
    },

    /** Starts again from the end of the log. Needed when a connection gets a new log path. */
    async startFresh(connectionId: string) {
      await db.delete(savedLogPositions).where(eq(savedLogPositions.connectionId, connectionId))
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
        if (choice.enabled) return
        // Forgotten, so that turning it on later doesn't copy lines written while it was off.
        await tx.delete(savedLogPositions).where(eq(savedLogPositions.connectionId, id))
        if (!choice.keep) await tx.delete(savedLogLines).where(eq(savedLogLines.connectionId, id))
      })
      // Find the end of the log at the next chance, not after the usual wait.
      for (const key of nextRead.keys()) if (key.startsWith(`${id}|`)) nextRead.delete(key)
    },

    count: (connectionId: string) => db.$count(savedLogLines, eq(savedLogLines.connectionId, connectionId)),
  }
}

export const deleteExpired = (db: Database) =>
  db.delete(savedLogLines).where(lt(savedLogLines.savedAt, sql`now() - make_interval(days => ${KEEP_DAYS})`))
