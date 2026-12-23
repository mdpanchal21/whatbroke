import { setTimeout as sleep } from 'node:timers/promises'
import { and, asc, eq, gt, inArray, lte, ne, sql } from 'drizzle-orm'
import type { Services } from '../../app.js'
import type { Database } from '../../database/database.js'
import { awsConnections, servers, users } from '../../database/schema.js'
import { logError, UserError } from '../../shared/errors.js'

/** How often a quiet log is read. The website tells users this number. */
export const QUIET_SECONDS = 30
// One read returns at most 20,000 bytes, so a log that grows fast is read again sooner.
const BUSY_SECONDS = 5
const BUSY_CHARS = 5_000
const MAX_WAIT_SECONDS = 600
/** Longer than any read takes. After this, a server taken by a crashed worker is free again. */
const CLAIM_SECONDS = 60
const CHECK_SERVERS_MINUTES = 5
const PAUSE_AFTER_DAYS = 30

const MAX_READS = 10
const LOOK_EVERY_MS = 1_000
const STOP_WAIT_MS = 5_000

const secondsFromNow = (seconds: number) => sql`now() + make_interval(secs => ${seconds})`

/**
 * Saves new log lines in the background, for connections with saving turned on. All its state is in the database, so it
 * continues after a restart, and several copies of the API can run at once without reading the same server twice.
 */
export function createLogSaver(
  db: Database,
  { savedLogs, connections, servers: serversService }: Pick<Services, 'savedLogs' | 'connections' | 'servers'>,
  { demo = false, maxReads = MAX_READS } = {},
) {
  const running = new Set<Promise<void>>()
  let timer: NodeJS.Timeout | undefined
  let looking: Promise<void> | null = null

  const run = (job: Promise<void>) => {
    const tracked = job.catch(logError).finally(() => running.delete(tracked))
    running.add(tracked)
  }

  const wanted = and(
    awsConnections.saveLogs,
    ne(awsConnections.status, 'pending'),
    demo ? undefined : eq(awsConnections.kind, 'aws'),
    gt(users.lastLoginAt, sql`now() - make_interval(days => ${PAUSE_AFTER_DAYS})`),
  )

  /** Takes servers whose turn it is, so that no other worker takes them too. */
  const claimServers = (limit: number) =>
    db
      .update(servers)
      .set({ nextSaveAt: secondsFromNow(CLAIM_SECONDS) })
      .where(
        inArray(
          servers.id,
          db
            .select({ id: servers.id })
            .from(servers)
            .innerJoin(awsConnections, eq(awsConnections.id, servers.connectionId))
            .innerJoin(users, eq(users.id, servers.userId))
            .where(and(wanted, servers.online, lte(servers.nextSaveAt, sql`now()`)))
            .orderBy(asc(servers.nextSaveAt))
            .limit(limit)
            .for('update', { of: servers, skipLocked: true }),
        ),
      )
      .returning({ id: servers.id, userId: servers.userId })

  /** Takes connections whose server list is old. Servers may have been added, stopped or started in AWS. */
  const claimConnections = (limit: number) =>
    db
      .update(awsConnections)
      .set({ lastCheckedAt: sql`now()` })
      .where(
        inArray(
          awsConnections.id,
          db
            .select({ id: awsConnections.id })
            .from(awsConnections)
            .innerJoin(users, eq(users.id, awsConnections.userId))
            .where(and(wanted, lte(awsConnections.lastCheckedAt, sql`now() - make_interval(mins => ${CHECK_SERVERS_MINUTES})`)))
            .orderBy(asc(awsConnections.lastCheckedAt))
            .limit(limit)
            .for('update', { of: awsConnections, skipLocked: true }),
        ),
      )
      .returning()

  async function saveServer({ id, userId }: { id: string; userId: string }) {
    try {
      const server = await serversService.find(userId, id)
      const { instanceId, connectionId, connection } = server
      const source = { userId, connectionId, instanceId, documentName: connection.documentName }
      const size = await savedLogs.save(source, serversService.readerFor(server))
      await db
        .update(servers)
        .set({
          nextSaveAt: secondsFromNow(size > BUSY_CHARS ? BUSY_SECONDS : QUIET_SECONDS),
          lastSaveAt: sql`now()`,
          saveFailures: 0,
          saveError: null,
        })
        .where(eq(servers.id, id))
    } catch (err) {
      if (!(err instanceof UserError)) logError(err)
      // Waits twice as long after each failure: 1 minute, 2, 4, 8, then every 10.
      await db
        .update(servers)
        .set({
          nextSaveAt: sql`now() + make_interval(secs => least(${MAX_WAIT_SECONDS}, ${QUIET_SECONDS * 2} * 2 ^ least(${servers.saveFailures}, 10)))`,
          saveFailures: sql`${servers.saveFailures} + 1`,
          saveError: err instanceof UserError ? err.message : 'Something went wrong on our side.',
        })
        .where(eq(servers.id, id))
    }
  }

  async function checkServers(connection: typeof awsConnections.$inferSelect) {
    try {
      await connections.refresh(connection)
    } catch (err) {
      if (!(err instanceof UserError)) logError(err) // the connection page already shows that the check failed
    }
  }

  /** Starts everything whose turn it is, as far as there is room. */
  async function look() {
    const room = () => maxReads - running.size
    if (room() > 0) for (const connection of await claimConnections(room())) run(checkServers(connection))
    if (room() > 0) for (const server of await claimServers(room())) run(saveServer(server))
  }

  const finished = async () => {
    await looking
    await Promise.all(running)
  }

  return {
    start() {
      timer = setInterval(() => {
        looking ??= look()
          .catch(logError)
          .finally(() => (looking = null))
      }, LOOK_EVERY_MS)
    },

    /** Starts nothing new and gives running reads a moment to finish. Anything cut off is simply read again later. */
    async stop() {
      clearInterval(timer)
      await Promise.race([finished(), sleep(STOP_WAIT_MS, undefined, { ref: false })])
    },

    /** One round, for tests. */
    async runOnce() {
      await look()
      await finished()
    },
  }
}
