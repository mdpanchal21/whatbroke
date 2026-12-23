import { eq, sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import type { LogChunk } from '../../src/aws/log-output.js'
import { awsConnections, problems, savedLogPositions } from '../../src/database/schema.js'
import { trimProblems } from '../../src/modules/problems/problems.service.js'
import { createSavedLogsService, deleteExpired } from '../../src/modules/saved-logs/saved-logs.service.js'
import { chunk, connect, fakeServer, login, options, type Agent } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)
const app = createApp(db, { ...options, aws: { ...options.aws, listServers: async () => [fakeServer(1), fakeServer(2)] } })

const ERROR = ['ERROR TypeError: x is undefined', '    at pay (/app/pay.js:9:1)']
const OK = 'INFO ok'

/** A connected server with saving on. `log` pretends that these lines were added to its log. */
async function setup() {
  const agent = await login(app)
  const { id, serverId } = await connect(agent)
  await agent.put(`/connections/${id}/save-logs`).send({ enabled: true })
  const { userId } = (await db.query.awsConnections.findFirst({ where: eq(awsConnections.id, id) }))!
  const service = createSavedLogsService(db)
  const owner = { userId, connectionId: id, instanceId: fakeServer(1).instanceId }
  let offset = 0
  const log = async (lines: string[], extra: Partial<LogChunk> = {}, instanceId = owner.instanceId) => {
    if (lines.length > 0) offset++
    const cursor = { inode: '7', offset: String(offset) }
    await service.save({ ...owner, instanceId, documentName: 'stack-ReadLog-XY' }, async () => chunk(lines, { cursor, ...extra }))
  }
  await log(['before saving was turned on'])
  return { agent, id, serverId, owner, log }
}
const list = async (agent: Agent, fixed = false) => (await agent.get('/problems').query({ fixed })).body.problems
const markFixed = (agent: Agent, id: string, fixed: unknown = true) => agent.put(`/problems/${id}/fixed`).send({ fixed })
const fixedLongAgo = () => db.update(problems).set({ fixedAt: sql`now() - interval '2 minutes'` })

describe('finding problems in saved logs', () => {
  it('counts the same error once in the list, with its trace, server and connection', async () => {
    const { agent, id, serverId, log } = await setup()
    await log([OK, ...ERROR, OK, ...ERROR, OK])
    await log([...ERROR, OK, 'ERROR something else', OK])
    const found = await list(agent)
    expect(found.map((p: { title: string; count: number }) => [p.title, p.count]).sort()).toEqual([
      ['TypeError: x is undefined', 3],
      ['something else', 1],
    ])
    const { id: problemId } = found.find((p: { count: number }) => p.count === 3)
    const res = await agent.get(`/problems/${problemId}`)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.problem).toMatchObject({
      trace: ERROR.join('\n'),
      serverId,
      serverName: 'web-1',
      connectionId: id,
      connectionName: 'Production',
      fixed: false,
      cameBack: false,
    })
  })

  it('joins an error that was cut in two by a read, and counts it once', async () => {
    const { agent, log } = await setup()
    await log([OK, ERROR[0]!])
    expect(await list(agent)).toEqual([])
    await log([ERROR[1]!, OK])
    const [problem] = await list(agent)
    expect(problem.count).toBe(1)
    expect((await agent.get(`/problems/${problem.id}`)).body.problem.trace).toBe(ERROR.join('\n'))
  })

  it('reports a last error when the log goes quiet, once', async () => {
    const { agent, log } = await setup()
    await log(ERROR)
    await log([])
    await log([])
    expect(await list(agent)).toMatchObject([{ count: 1 }])
  })

  it('does not join lines across a gap', async () => {
    const { agent, log } = await setup()
    await log([ERROR[0]!])
    await log(['    at somewhere else', OK], { skippedBytes: 5_000 })
    const [problem] = await list(agent)
    expect((await agent.get(`/problems/${problem.id}`)).body.problem.trace).toBe(ERROR[0])
  })

  it('hides secrets in problems too', async () => {
    const { agent, log } = await setup()
    await log(['ERROR login failed password=hunter2', OK])
    await log(['ERROR unfinished token=hunter3'])
    const [problem] = await list(agent)
    expect(problem.title).toBe('login failed password=[hidden]')
    expect(JSON.stringify(await db.select().from(savedLogPositions))).not.toContain('hunter')
  })

  it('keeps servers apart', async () => {
    const { agent, log } = await setup()
    await log([...ERROR, OK])
    await log([OK], {}, fakeServer(2).instanceId)
    await log([...ERROR, OK], {}, fakeServer(2).instanceId)
    expect((await list(agent)).map((p: { serverName: string }) => p.serverName).sort()).toEqual(['web-1', 'web-2'])
  })
})

describe('marking a problem as fixed', () => {
  it('moves it to the other list and back', async () => {
    const { agent, log } = await setup()
    await log([...ERROR, OK])
    const [{ id }] = await list(agent)
    expect((await markFixed(agent, id)).status).toBe(204)
    expect([await list(agent), await list(agent, true)]).toMatchObject([[], [{ id, fixed: true }]])
    await markFixed(agent, id, false)
    expect(await list(agent)).toMatchObject([{ id, fixed: false, cameBack: false }])
    expect((await markFixed(agent, id, 'yes')).status).toBe(400)
  })

  it('opens again when the error comes back, but not for a line that was read late', async () => {
    const { agent, log } = await setup()
    await log([...ERROR, OK])
    const [{ id }] = await list(agent)
    await markFixed(agent, id)
    await log([...ERROR, OK])
    expect(await list(agent, true)).toMatchObject([{ id, count: 2 }])

    await fixedLongAgo()
    await log([...ERROR, OK])
    expect(await list(agent)).toMatchObject([{ id, count: 3, cameBack: true, fixed: false }])
    await log([...ERROR, OK])
    expect(await list(agent)).toMatchObject([{ count: 4, cameBack: true }])
    await markFixed(agent, id)
    expect(await list(agent, true)).toMatchObject([{ cameBack: false }])
  })
})

describe('privacy and clean-up', () => {
  it("never shows or changes another user's problems", async () => {
    const { agent, log } = await setup()
    await log(['ERROR private', OK])
    const [{ id }] = await list(agent)
    const bob = await login(app)
    expect((await bob.get('/problems')).body).toEqual({ problems: [], saving: false })
    expect((await bob.get(`/problems/${id}`)).status).toBe(404)
    expect((await markFixed(bob, id)).status).toBe(404)
    expect(await list(agent)).toHaveLength(1)
  })

  it('says if anything is being saved, and refuses a bad filter', async () => {
    const { agent } = await setup()
    expect((await agent.get('/problems')).body).toEqual({ problems: [], saving: true })
    expect((await agent.get('/problems?fixed=maybe')).status).toBe(400)
  })

  it('keeps or deletes problems together with the saved logs', async () => {
    const { agent, id, serverId, log } = await setup()
    await log([...ERROR, OK])
    await agent.put(`/connections/${id}/save-logs`).send({ enabled: false, keep: true })
    expect(await list(agent)).toHaveLength(1)
    await agent.put(`/connections/${id}/save-logs`).send({ enabled: false, keep: false })
    expect(await list(agent)).toEqual([])

    await agent.put(`/connections/${id}/save-logs`).send({ enabled: true })
    await log([OK])
    await log([...ERROR, OK, 'ERROR unfinished'])
    await agent.delete(`/servers/${serverId}/saved-log`)
    await log([OK])
    expect(await list(agent)).toEqual([])
    await log([...ERROR, OK])
    await agent.delete(`/connections/${id}`)
    expect(await list(agent)).toEqual([])
  })

  it('deletes problems not seen for 7 days, and the oldest above the limit', async () => {
    const { agent, owner, log } = await setup()
    await log(['ERROR a', OK, 'ERROR b', OK, 'ERROR c', OK])
    const age = (title: string, days: number) =>
      db
        .update(problems)
        .set({ lastSeenAt: sql`now() - make_interval(days => ${days})` })
        .where(eq(problems.title, title))
    await age('a', 8)
    await age('b', 6)
    await deleteExpired(db)
    const titles = async () => (await list(agent)).map((p: { title: string }) => p.title)
    expect(await titles()).toEqual(['c', 'b'])
    await trimProblems(db, owner, 1)
    expect(await titles()).toEqual(['c'])
  })
})
