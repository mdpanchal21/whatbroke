import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import { UserError } from '../../src/shared/errors.js'
import type { FoundServer, Target } from '../../src/aws/gateway.js'
import { CODE, createConnection, fakeServer, login, options, sameUser } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const listServers = vi.fn<(t: Target) => Promise<FoundServer[]>>()
const readLog = vi.fn(options.aws.readLog)
const app = createApp(db, { ...options, aws: { listServers, readLog } })
beforeEach(() => {
  listServers.mockReset().mockResolvedValue([fakeServer(1), fakeServer(2, false)])
  readLog.mockReset().mockImplementation(options.aws.readLog)
})

describe('AWS connections', () => {
  it('connects with a code and lists the servers', async () => {
    const agent = await login(app)
    const connection = await createConnection(agent)
    expect(connection).toMatchObject({ status: 'pending', servers: [] })

    const res = await agent.post(`/connections/${connection.id}/connect`).send({ code: `  ${CODE}\n` })
    expect(res.status).toBe(200)
    expect(res.body.connection).toMatchObject({ status: 'connected', region: 'ap-south-1', logPath: '/var/log/app.log' })
    expect(res.body.connection.servers).toMatchObject([
      { name: 'web-1', online: true },
      { name: 'web-2', online: false },
    ])
    expect(listServers).toHaveBeenCalledWith(expect.objectContaining({ externalId: connection.externalId }))
  })

  it('ignores an external ID sent by the user', async () => {
    const agent = await login(app)
    const { id, externalId } = await createConnection(agent)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE, externalId: 'stolen', external_id: 'stolen' })
    expect(listServers.mock.calls[0]![0].externalId).toBe(externalId)
  })

  it('refuses broken codes without calling AWS', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    const bad = [
      '',
      'hello',
      CODE.replace('whatbroke1', 'whatbroke2'),
      CODE.replace('ap-south-1', 'evil.com/#'),
      CODE.replace(':role/', ':user/'),
      CODE.replace('/var/log/app.log', 'app.log'),
      CODE + '|extra',
    ]
    for (const code of bad) expect((await agent.post(`/connections/${id}/connect`).send({ code })).status, code).toBe(400)
    expect(listServers).not.toHaveBeenCalled()
  })

  it('stays pending and shows the reason when AWS refuses', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    listServers.mockRejectedValue(new UserError(400, 'AWS refused access.'))
    const res = await agent.post(`/connections/${id}/connect`).send({ code: CODE })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('AWS refused access.')
    expect((await agent.get(`/connections/${id}`)).body.connection.status).toBe('pending')
  })

  it('refresh adds, updates and removes servers, and marks failures', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    expect((await agent.post(`/connections/${id}/refresh`)).status).toBe(400)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE })

    listServers.mockResolvedValue([fakeServer(2, true), fakeServer(3)])
    const res = await agent.post(`/connections/${id}/refresh`)
    expect(res.body.connection.servers).toMatchObject([
      { name: 'web-2', online: true },
      { name: 'web-3', online: true },
    ])

    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    listServers.mockRejectedValue(new Error('secret internal detail'))
    const failed = await agent.post(`/connections/${id}/refresh`)
    expect(failed.status).toBe(500)
    expect(failed.text).not.toContain('secret internal detail')
    log.mockRestore()
    const after = (await agent.get(`/connections/${id}`)).body.connection
    expect(after.status).toBe('error')
    expect(after.servers).toHaveLength(2)
  })

  it("never lets one user see or change another user's connection", async () => {
    const [alice, bob] = [await login(app), await login(app)]
    const { id } = await createConnection(alice)
    await alice.post(`/connections/${id}/connect`).send({ code: CODE })
    listServers.mockClear()

    expect((await bob.get('/connections')).body.connections).toEqual([])
    const attempts = [
      bob.get(`/connections/${id}`),
      bob.post(`/connections/${id}/connect`).send({ code: CODE }),
      bob.post(`/connections/${id}/refresh`),
      bob.delete(`/connections/${id}`),
    ]
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404)
    expect(listServers).not.toHaveBeenCalled()
    expect((await alice.get(`/connections/${id}`)).body.connection.servers).toHaveLength(2)
  })

  it('renames a connection', async () => {
    const [agent, other] = [await login(app), await login(app)]
    const { id } = await createConnection(agent)
    expect((await agent.put(`/connections/${id}/name`).send({ name: ' Shop ' })).status).toBe(204)
    for (const name of ['', '  ', 'x'.repeat(101), undefined, 5]) {
      expect((await agent.put(`/connections/${id}/name`).send({ name })).status).toBe(400)
    }
    expect((await other.put(`/connections/${id}/name`).send({ name: 'Mine' })).status).toBe(404)
    expect((await agent.get(`/connections/${id}`)).body.connection.name).toBe('Shop')
  })

  it('takes a new code for the same AWS account, and keeps the old one when the new one is refused', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE, saveLogs: true })
    const serverId = (await agent.get(`/connections/${id}`)).body.connection.servers[0].id
    const newCode = CODE.replace('ReadLog-XY', 'ReadLog-ZZ').replace('app.log', 'new.log')
    const path = async () => (await agent.get(`/connections/${id}`)).body.connection.logPath

    listServers.mockClear()
    for (const other of [newCode.replace('ap-south-1', 'us-east-1'), newCode.replace('123456789012', '999999999999')]) {
      const res = await agent.post(`/connections/${id}/connect`).send({ code: other })
      expect([res.status, res.body.error]).toEqual([400, expect.stringContaining('another AWS account or region')])
    }
    expect(listServers).not.toHaveBeenCalled()
    listServers.mockRejectedValueOnce(new UserError(400, 'AWS refused access.'))
    expect((await agent.post(`/connections/${id}/connect`).send({ code: newCode })).status).toBe(400)
    expect(await path()).toBe('/var/log/app.log')

    // The server list works with an old code too, so the log is really read, on servers that are online.
    readLog.mockRejectedValue(new UserError(400, 'AWS refused to read this log.'))
    const refused = await agent.post(`/connections/${id}/connect`).send({ code: newCode })
    expect([refused.status, refused.body.error]).toEqual([400, 'AWS refused to read this log.'])
    expect(readLog.mock.calls.map(([target]) => [target.instanceId, target.documentName])).toEqual([
      [fakeServer(1).instanceId, 'stack-ReadLog-ZZ'],
    ])
    expect(await path()).toBe('/var/log/app.log')

    // One server that works is enough.
    listServers.mockResolvedValue([fakeServer(1), fakeServer(2)])
    readLog.mockReset().mockRejectedValueOnce(new UserError(400, 'No such file.')).mockImplementation(options.aws.readLog)
    const res = await agent.post(`/connections/${id}/connect`).send({ code: newCode })
    expect(res.body.connection).toMatchObject({ logPath: '/var/log/new.log', status: 'connected', saveLogs: true })
    expect(res.body.connection.servers[0].id).toBe(serverId)
  })

  it('deletes a connection', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    expect((await agent.delete(`/connections/${id}`)).status).toBe(204)
    expect((await agent.get(`/connections/${id}`)).status).toBe(404)
    expect((await agent.get('/connections/not-a-uuid')).status).toBe(404)
  })

  it('offers the demo only when it is switched on', async () => {
    expect((await (await login(app)).post('/connections/demo')).status).toBe(404)

    const demoApp = createApp(db, { ...options, demo: { ...options.aws, listServers: async () => [fakeServer(0)] } })
    const agent = await login(demoApp)
    await agent.post('/connections/demo')
    await agent.post('/connections/demo')
    const { body } = await agent.get('/connections')
    expect(body.connections).toHaveLength(1)
    expect(body.connections[0]).toMatchObject({ kind: 'demo', status: 'connected', servers: [{ online: true }] })
  })

  it('refuses a bad name or region', async () => {
    const agent = await login(app)
    for (const body of [
      {},
      { name: '   ', region: 'us-east-1' },
      { name: 'x'.repeat(101), region: 'us-east-1' },
      { name: 'ok' },
      { name: 'ok', region: 'evil.com/#' },
    ]) {
      expect((await agent.post('/connections').send(body)).status, JSON.stringify(body)).toBe(400)
    }
    expect((await agent.get('/connections')).body.connections).toEqual([])
  })

  it('changes nothing when saving fails halfway', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    // The first server is fine. The database refuses the second one's ID.
    listServers.mockResolvedValue([fakeServer(1), { ...fakeServer(2), instanceId: 'broken' }])
    expect((await agent.post(`/connections/${id}/connect`).send({ code: CODE })).status).toBe(500)
    log.mockRestore()
    expect((await agent.get(`/connections/${id}`)).body.connection).toMatchObject({
      status: 'pending',
      region: 'us-east-1',
      logPath: null,
      servers: [],
    })
  })

  it('keeps the servers of two connections apart', async () => {
    const agent = await login(app)
    const [one, two] = [await createConnection(agent), await createConnection(agent)]
    await agent.post(`/connections/${one.id}/connect`).send({ code: CODE })
    listServers.mockResolvedValue([])
    await agent.post(`/connections/${two.id}/connect`).send({ code: CODE })
    const { connections } = (await agent.get('/connections')).body
    expect(connections.map((c: { servers: unknown[] }) => c.servers.length)).toEqual([2, 0])
  })

  it('refreshes the demo, never gives it an AWS code, and stops when demo mode is switched off', async () => {
    let online = true
    const demo = { ...options.aws, listServers: async () => [fakeServer(0, online)] }
    const agent = await login(createApp(db, { ...options, demo }))
    const { id } = (await agent.post('/connections/demo')).body.connection
    online = false
    expect((await agent.post(`/connections/${id}/refresh`)).body.connection.servers).toMatchObject([{ online: false }])
    expect((await agent.post(`/connections/${id}/connect`).send({ code: CODE })).status).toBe(400)

    const res = await (await sameUser(agent, app)).post(`/connections/${id}/refresh`)
    expect([res.status, res.body]).toEqual([400, { error: 'Demo mode is off' }])
  })
})
