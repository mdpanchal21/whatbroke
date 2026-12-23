import { asc, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, createServices } from '../../src/app.js'
import type { FoundServer, Gateway } from '../../src/aws/gateway.js'
import { FIRST_READ, type LogChunk } from '../../src/aws/log-output.js'
import { awsConnections, savedLogLines, servers, users } from '../../src/database/schema.js'
import { createLogSaver } from '../../src/modules/saved-logs/log-saver.js'
import { UserError } from '../../src/shared/errors.js'
import { chunk, CODE, connect, createConnection, fakeServer, login, options, sameUser } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const readLog = vi.fn<Gateway['readLog']>()
let found: FoundServer[]
const listServers = vi.fn<Gateway['listServers']>(async () => found)
const withAws = { ...options, aws: { listServers, readLog } }
const app = createApp(db, withAws)
/** A new worker knows nothing except what is in the database, like after a restart. */
const newWorker = (settings = {}) => createLogSaver(db, createServices(db, withAws), settings)

beforeEach(async () => {
  await db.delete(users) // the worker looks at everyone, so each test starts empty
  found = [fakeServer(1)]
  listServers.mockClear()
  readLog.mockReset().mockResolvedValue(chunk([]))
})

const at = (offset: number, lines: string[] = []) => chunk(lines, { cursor: { inode: '7', offset: String(offset) } })
const saved = async () => (await db.select().from(savedLogLines).orderBy(asc(savedLogLines.id))).map((l) => l.text)
const readsOf = (n: number) => readLog.mock.calls.filter(([t]) => t.instanceId === fakeServer(n).instanceId).length
const makeAllDue = () => db.update(servers).set({ nextSaveAt: sql`now()` })
const secondsToNext = async () =>
  (await db.select({ s: sql<number>`round(extract(epoch FROM ${servers.nextSaveAt} - now()))::int` }).from(servers))[0]!.s

async function setup() {
  const agent = await login(app)
  const { id } = await connect(agent)
  await agent.put(`/connections/${id}/save-logs`).send({ enabled: true })
  return { agent, id }
}

describe('saving in the background', () => {
  it('saves new lines with nobody watching, and continues after a restart without repeats', async () => {
    const { agent, id } = await setup()
    readLog.mockResolvedValueOnce(at(10, ['old']))
    await newWorker().runOnce()
    for (const [offset, line] of [
      [20, 'one'],
      [30, 'two'],
    ] as const) {
      await makeAllDue()
      readLog.mockResolvedValueOnce(at(offset, [line]))
      await newWorker().runOnce()
    }
    expect(readLog.mock.calls.map((c) => c[1])).toEqual([FIRST_READ, at(10).cursor, at(20).cursor])
    expect(await saved()).toEqual(['one', 'two'])
    const { body } = await agent.get(`/connections/${id}`)
    expect(body.saved).toEqual({ lines: 2, secondsSinceRead: expect.any(Number), problems: [] })
  })

  it('starts by itself when the user says yes while connecting', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE, saveLogs: true })
    readLog.mockResolvedValueOnce(at(10, ['old']))
    await newWorker().runOnce()
    await makeAllDue()
    readLog.mockResolvedValueOnce(at(20, ['new']))
    await newWorker().runOnce()
    expect(await saved()).toEqual(['new'])
  })

  it('reads a quiet log every 30 seconds and a busy one every 5', async () => {
    await setup()
    const worker = newWorker()
    await worker.runOnce()
    expect(await secondsToNext()).toBe(30)
    await worker.runOnce()
    expect(readLog).toHaveBeenCalledTimes(1)

    await makeAllDue()
    readLog.mockResolvedValueOnce(at(2, ['x'.repeat(6_000)]))
    await worker.runOnce()
    expect(await secondsToNext()).toBe(5)
  })

  it('waits longer after each failure, says what is wrong, and recovers', async () => {
    const { agent, id } = await setup()
    const problems = async () => (await agent.get(`/connections/${id}`)).body.saved.problems
    readLog.mockRejectedValue(new UserError(429, 'Too many requests.'))
    for (const wait of [60, 120, 240, 480, 600, 600]) {
      await makeAllDue()
      await newWorker().runOnce()
      expect(await secondsToNext()).toBe(wait)
    }
    expect(await problems()).toEqual([{ instanceId: fakeServer(1).instanceId, name: 'web-1', message: 'Too many requests.' }])

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    readLog.mockRejectedValueOnce(new Error('internal detail'))
    await makeAllDue()
    await newWorker().runOnce()
    expect(JSON.stringify(await problems())).not.toContain('internal detail')
    log.mockRestore()

    readLog.mockResolvedValue(chunk([]))
    await makeAllDue()
    await newWorker().runOnce()
    expect([await problems(), await secondsToNext()]).toEqual([[], 30])
  })

  it('keeps saving the other servers when one is broken', async () => {
    found = [fakeServer(1), fakeServer(2)]
    await setup()
    readLog.mockImplementation(async ({ instanceId }, cursor) => {
      if (instanceId === fakeServer(1).instanceId) throw new UserError(504, 'No answer.')
      return cursor.inode === '0' ? at(10) : at(20, ['fine'])
    })
    await newWorker().runOnce()
    await makeAllDue()
    await newWorker().runOnce()
    expect(await saved()).toEqual(['fine'])
  })

  it('never reads a server twice at once, even with two workers, and limits reads at the same time', async () => {
    found = [1, 2, 3, 4, 5].map((n) => fakeServer(n))
    await setup()
    await Promise.all([newWorker({ maxReads: 3 }).runOnce(), newWorker({ maxReads: 3 }).runOnce()])
    expect([1, 2, 3, 4, 5].map(readsOf)).toEqual([1, 1, 1, 1, 1])

    await makeAllDue()
    readLog.mockClear()
    await newWorker({ maxReads: 2 }).runOnce()
    expect(readLog).toHaveBeenCalledTimes(2)
  })

  it('stores nothing when saving is turned off during a read, and then stops reading', async () => {
    const { agent, id } = await setup()
    readLog.mockResolvedValueOnce(at(10))
    await newWorker().runOnce()
    await makeAllDue()
    let finish!: (c: LogChunk) => void
    readLog.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const round = newWorker().runOnce()
    await vi.waitFor(() => expect(readLog).toHaveBeenCalledTimes(2))
    await agent.put(`/connections/${id}/save-logs`).send({ enabled: false, keep: false })
    finish(at(20, ['late']))
    await round
    expect(await saved()).toEqual([])
    await makeAllDue()
    await newWorker().runOnce()
    expect(readLog).toHaveBeenCalledTimes(2)
  })

  it('reads only for users who turned it on, with their own AWS details, and keeps their lines apart', async () => {
    const alice = await setup()
    const bob = await login(app)
    const { id: bobs } = await connect(bob)
    readLog.mockResolvedValueOnce(at(10))
    await newWorker().runOnce()
    await makeAllDue()
    readLog.mockResolvedValueOnce(at(20, ['for alice']))
    await newWorker().runOnce()
    expect(readLog).toHaveBeenCalledTimes(2)
    const { externalId } = (await alice.agent.get(`/connections/${alice.id}`)).body.connection
    expect(readLog.mock.lastCall![0].externalId).toBe(externalId)
    expect((await bob.get(`/connections/${bobs}`)).body.saved.lines).toBe(0)
    expect((await bob.get(`/connections/${alice.id}`)).status).toBe(404)
  })

  it('pauses for a user who stayed away for 30 days, until they log in again', async () => {
    const { agent } = await setup()
    await db.update(users).set({ lastLoginAt: sql`now() - interval '31 days'` })
    await newWorker().runOnce()
    expect(readLog).not.toHaveBeenCalled()
    await sameUser(agent, app)
    await newWorker().runOnce()
    expect(readLog).toHaveBeenCalledTimes(1)
  })

  it('skips the demo when demo mode is off', async () => {
    const demo = { listServers: async () => [fakeServer(0)], readLog: vi.fn(async () => at(1)) }
    const demoOptions = { ...withAws, demo }
    const agent = await login(createApp(db, demoOptions))
    const { id } = (await agent.post('/connections/demo')).body.connection
    await agent.put(`/connections/${id}/save-logs`).send({ enabled: true })
    await newWorker().runOnce()
    expect(demo.readLog).not.toHaveBeenCalled()
    await createLogSaver(db, createServices(db, demoOptions), { demo: true }).runOnce()
    expect(demo.readLog).toHaveBeenCalledTimes(1)
  })
})

describe('checking the server list', () => {
  const makeOld = () => db.update(awsConnections).set({ lastCheckedAt: sql`now() - interval '6 minutes'` })

  it('notices new, stopped and started servers, once every 5 minutes', async () => {
    await setup()
    await newWorker().runOnce()
    found = [fakeServer(1, false), fakeServer(2)]
    await newWorker().runOnce()
    expect(listServers).toHaveBeenCalledTimes(1) // from connecting

    await makeOld()
    await Promise.all([newWorker().runOnce(), newWorker().runOnce()])
    expect(listServers).toHaveBeenCalledTimes(2)
    readLog.mockClear() // the new server may already have been read once
    await makeAllDue()
    await newWorker().runOnce()
    expect([readsOf(1), readsOf(2)]).toEqual([0, 1])
  })

  it('shows a failed check, and does not undo a new connection made meanwhile', async () => {
    const { agent, id } = await setup()
    await makeOld()
    listServers.mockRejectedValueOnce(new UserError(400, 'AWS refused access.'))
    await newWorker().runOnce()
    expect((await agent.get(`/connections/${id}`)).body.connection.status).toBe('error')

    await makeOld()
    let finish!: (s: FoundServer[]) => void
    listServers.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const round = newWorker().runOnce()
    await vi.waitFor(() => expect(listServers).toHaveBeenCalledTimes(3)) // connecting, the failed check, this one
    await db.update(awsConnections).set({ roleArn: 'arn:aws:iam::123456789012:role/another', status: 'connected' })
    finish([])
    await round
    expect((await agent.get(`/connections/${id}`)).body.connection.servers).toHaveLength(1)
  })
})

describe('start and stop', () => {
  it('works by itself, and stop waits for a running read', async () => {
    await setup()
    let finish!: (c: LogChunk) => void
    readLog.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const worker = newWorker()
    worker.start()
    await vi.waitFor(() => expect(readLog).toHaveBeenCalled(), { timeout: 4_000 })
    let stopped = false
    const stopping = worker.stop().then(() => (stopped = true))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(stopped).toBe(false)
    finish(at(10))
    await stopping
    expect(await secondsToNext()).toBe(30)
  })
})
