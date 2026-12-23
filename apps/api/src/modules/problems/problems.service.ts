import { createHash } from 'node:crypto'
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../../database/database.js'
import { awsConnections, problems, servers } from '../../database/schema.js'
import { UserError } from '../../shared/errors.js'
import type { FoundProblem } from './detect-problems.js'

const MAX_LISTED = 200
export const MAX_PER_SERVER = 500
/** Lines are saved up to 30 seconds late, so an error seen just after "Mark as fixed" can be from before it. */
const FIXED_GRACE_SECONDS = 60

type Owner = { userId: string; connectionId: string; instanceId: string }
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
export type ProblemsService = ReturnType<typeof createProblemsService>

const ofServer = ({ userId, connectionId, instanceId }: Owner) =>
  and(eq(problems.userId, userId), eq(problems.connectionId, connectionId), eq(problems.instanceId, instanceId))

/** Adds these errors to their groups. Runs in the transaction that saves the lines, so each error counts exactly once. */
export async function recordProblems(tx: Transaction, owner: Owner, found: FoundProblem[]) {
  const groups = new Map<string, FoundProblem & { count: number }>()
  for (const problem of found) {
    const fingerprint = createHash('sha256').update(problem.fingerprint).digest('hex')
    const group = groups.get(fingerprint)
    if (group) group.count++
    else groups.set(fingerprint, { ...problem, fingerprint, count: 1 })
  }
  const rows = [...groups.values()].map((group) => ({ ...owner, ...group }))
  const cameBack = sql`(${problems.fixedAt} < now() - make_interval(secs => ${FIXED_GRACE_SECONDS}))`
  for (let i = 0; i < rows.length; i += 1_000) {
    await tx
      .insert(problems)
      .values(rows.slice(i, i + 1_000))
      .onConflictDoUpdate({
        target: [problems.connectionId, problems.instanceId, problems.fingerprint],
        set: {
          count: sql`${problems.count} + excluded.count`,
          lastSeenAt: sql`now()`,
          // The longest one, because a trace can be cut off when lines were skipped.
          trace: sql`CASE WHEN length(excluded.trace) > length(${problems.trace}) THEN excluded.trace ELSE ${problems.trace} END`,
          cameBack: sql`${problems.cameBack} OR coalesce(${cameBack}, false)`,
          fixedAt: sql`CASE WHEN ${cameBack} THEN NULL ELSE ${problems.fixedAt} END`,
        },
      })
  }
}

/** Keeps only the newest groups of one server, so a log with endless different errors can't fill the database. */
export const trimProblems = (db: Database, owner: Owner, max = MAX_PER_SERVER) =>
  db
    .delete(problems)
    .where(
      inArray(
        problems.id,
        db
          .select({ id: problems.id })
          .from(problems)
          .where(ofServer(owner))
          .orderBy(desc(problems.lastSeenAt), desc(problems.id))
          .offset(max),
      ),
    )

export const deleteProblems = (db: Pick<Database, 'delete'>, owner: Owner) => db.delete(problems).where(ofServer(owner))

export const deleteOldProblems = (db: Database, days: number) =>
  db.delete(problems).where(lt(problems.lastSeenAt, sql`now() - make_interval(days => ${days})`))

/** The groups of errors that were found in saved logs. */
export function createProblemsService(db: Database) {
  const select = () =>
    db
      .select({
        id: problems.id,
        title: problems.title,
        count: problems.count,
        cameBack: problems.cameBack,
        fixed: sql<boolean>`${problems.fixedAt} IS NOT NULL`,
        firstSeenAt: problems.firstSeenAt,
        lastSeenAt: problems.lastSeenAt,
        // Counted by the database, so a wrong clock on the user's computer doesn't matter.
        secondsSinceSeen: sql<number>`extract(epoch FROM now() - ${problems.lastSeenAt})::int`,
        instanceId: problems.instanceId,
        // Empty when the server is no longer in the list from AWS. Its problems stay.
        serverId: servers.id,
        serverName: servers.name,
        connectionId: awsConnections.id,
        connectionName: awsConnections.name,
        trace: problems.trace,
      })
      .from(problems)
      .innerJoin(awsConnections, eq(awsConnections.id, problems.connectionId))
      .leftJoin(servers, and(eq(servers.connectionId, problems.connectionId), eq(servers.instanceId, problems.instanceId)))

  const owned = (userId: string, id: string) => {
    if (!z.uuid().safeParse(id).success) throw new UserError(404, 'Problem not found')
    return and(eq(problems.id, id), eq(problems.userId, userId))
  }

  return {
    async list(userId: string, fixed: boolean) {
      const found = await select()
        .where(and(eq(problems.userId, userId), fixed ? isNotNull(problems.fixedAt) : isNull(problems.fixedAt)))
        .orderBy(desc(problems.lastSeenAt), desc(problems.id))
        .limit(MAX_LISTED)
      const saving = await db.$count(awsConnections, and(eq(awsConnections.userId, userId), awsConnections.saveLogs))
      return { problems: found.map(({ trace: _, ...problem }) => problem), saving: saving > 0 }
    },

    // Another user's problem gives the same 404 as one that doesn't exist.
    async find(userId: string, id: string) {
      const [problem] = await select().where(owned(userId, id))
      if (!problem) throw new UserError(404, 'Problem not found')
      return problem
    },

    async setFixed(userId: string, id: string, fixed: boolean) {
      const changed = await db
        .update(problems)
        .set({ fixedAt: fixed ? sql`now()` : null, cameBack: false })
        .where(owned(userId, id))
      if (changed.rowCount !== 1) throw new UserError(404, 'Problem not found')
    },
  }
}
