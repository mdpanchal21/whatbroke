import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { UserError } from '../../src/shared/errors.js'
import type { Gateway } from '../../src/aws/gateway.js'
import { FIRST_READ } from '../../src/aws/log-output.js'
import { chunk, connect, fakeServer, login, options, sameUser, ROLE_ARN } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const readLog = vi.fn<Gateway['readLog']>()
const app = createApp(db, {
  ...options,
  aws: {
    listServers: async () => [fakeServer(1)],
    readLog,
  },
})
beforeEach(() => void readLog.mockReset().mockResolvedValue(chunk(['hello'])))

describe('server log', () => {
  it('shows the server and reads its log with the saved connection', async () => {
    const agent = await login(app)
    const { serverId, externalId } = await connect(agent)
    expect((await agent.get(`/servers/${serverId}`)).body.server).toMatchObject({
      name: 'web-1',
      logPath: '/var/log/app.log',
      connection: { name: 'Production', kind: 'aws' },
    })

    const res = await agent.get(`/servers/${serverId}/log`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ reset: true, next: 1, entries: [{ seq: 0, text: 'hello' }] })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(readLog).toHaveBeenCalledWith(
      {
        region: 'ap-south-1',
        roleArn: ROLE_ARN,
        externalId,
        instanceId: fakeServer(1).instanceId,
        documentName: 'stack-ReadLog-XY',
      },
      FIRST_READ,
    )
  })

  it('continues from a position, shares one read between tabs, and refuses a bad position', async () => {
    const agent = await login(app)
    const { serverId } = await connect(agent)
    const [a, b] = await Promise.all([agent.get(`/servers/${serverId}/log`), agent.get(`/servers/${serverId}/log`)])
    expect(b.body).toEqual(a.body)
    const next = await agent.get(`/servers/${serverId}/log`).query({ stream: a.body.stream, after: a.body.next })
    expect(next.body).toMatchObject({ reset: false, entries: [] })
    expect(readLog).toHaveBeenCalledTimes(1)

    for (const query of [
      { stream: "'; id", after: 1 },
      { stream: a.body.stream, after: -1 },
      { stream: a.body.stream, after: 'x' },
    ]) {
      expect((await agent.get(`/servers/${serverId}/log`).query(query)).status).toBe(400)
    }
  })

  it('goes back to older lines, one page at a time, and refuses a bad position', async () => {
    const agent = await login(app)
    const { serverId } = await connect(agent)
    readLog.mockResolvedValueOnce(chunk(['new'], { cursor: { inode: '18446744073709551', offset: '900' }, start: '800' }))
    const { older } = (await agent.get(`/servers/${serverId}/log`)).body
    expect(older).toEqual({ inode: '18446744073709551', before: '800' })

    const path = `/servers/${serverId}/log/older`
    readLog.mockResolvedValueOnce(chunk(['old'], { cursor: { inode: '18446744073709551', offset: '800' }, start: '0' }))
    const res = await agent.get(path).query(older)
    expect([res.status, res.body]).toEqual([200, { lines: ['old'], older: null }])
    expect(res.headers['cache-control']).toBe('no-store')
    expect(readLog.mock.lastCall![1]).toEqual(older)

    const reads = readLog.mock.calls.length
    for (const query of [
      {},
      { inode: 1 },
      { inode: "1'; id #", before: 5 },
      { inode: 1, before: 0 },
      { inode: 1, before: '5\n' },
    ]) {
      expect((await agent.get(path).query(query)).status, JSON.stringify(query)).toBe(400)
    }
    expect(readLog).toHaveBeenCalledTimes(reads)
  })

  it('limits how often one user can ask for older lines', async () => {
    const [ann, bob] = [await login(app), await login(app)]
    const [a, b] = [await connect(ann), await connect(bob)]
    const older = (agent: typeof ann, id: string) => agent.get(`/servers/${id}/log/older?inode=1&before=5`)
    for (let i = 0; i < 60; i++) await older(ann, a.serverId)
    expect((await older(ann, a.serverId)).status).toBe(429)
    expect((await older(bob, b.serverId)).status).toBe(200)
  })

  it("never lets anyone read another user's log", async () => {
    const { serverId } = await connect(await login(app))
    const bob = await login(app)
    for (const path of [`/servers/${serverId}`, `/servers/${serverId}/log`, `/servers/${serverId}/log/older?inode=1&before=5`]) {
      expect((await bob.get(path)).status, path).toBe(404)
      expect((await request(app).get(path)).status, path).toBe(401)
    }
    expect((await bob.get('/servers/not-a-uuid/log')).status).toBe(404)
    expect(readLog).not.toHaveBeenCalled()
  })

  it('passes on problems the user can fix and hides the rest', async () => {
    const agent = await login(app)
    const { serverId } = await connect(agent)
    const { serverId: other } = await connect(agent)
    readLog.mockRejectedValueOnce(new UserError(409, 'This server is offline.'))
    expect((await agent.get(`/servers/${serverId}/log`)).body).toEqual({ error: 'This server is offline.' })

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    readLog.mockRejectedValueOnce(new Error('internal detail'))
    const res = await agent.get(`/servers/${other}/log`)
    expect(res.status).toBe(500)
    expect(res.text).not.toContain('internal detail')
    log.mockRestore()
  })

  it('reads the demo through the demo gateway, never through AWS', async () => {
    const demo = { listServers: async () => [fakeServer(0)], readLog: async () => chunk(['from the demo']) }
    const agent = await login(createApp(db, { ...options, aws: { ...options.aws, readLog }, demo }))
    const { servers } = (await agent.post('/connections/demo')).body.connection
    expect((await agent.get(`/servers/${servers[0].id}/log`)).body.entries).toMatchObject([{ text: 'from the demo' }])
    expect(readLog).not.toHaveBeenCalled()

    const res = await (await sameUser(agent, app)).get(`/servers/${servers[0].id}/log`)
    expect([res.status, res.body]).toEqual([400, { error: 'Demo mode is off' }])
  })

  it('is gone after its connection is removed', async () => {
    const agent = await login(app)
    const { id, serverId } = await connect(agent)
    await agent.delete(`/connections/${id}`)
    expect((await agent.get(`/servers/${serverId}/log`)).status).toBe(404)
  })
})
