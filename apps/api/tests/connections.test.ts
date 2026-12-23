import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { UserError } from '../src/errors.js'
import type { FoundServer, Target } from '../src/gateway.js'
import { createTestDatabase, options } from './helpers.js'

const { pool, close } = await createTestDatabase()
afterAll(close)

const CODE = 'whatbroke1|ap-south-1|arn:aws:iam::123456789012:role/stack-WhatBrokeRole-AB12|stack-ReadLog-XY|/var/log/app.log'
const server = (n: number, online = true): FoundServer => ({
  instanceId: `i-${String(n).padStart(17, '0')}`,
  name: `web-${n}`,
  online,
  lastSeenAt: new Date(),
})
const listServers = vi.fn<(t: Target) => Promise<FoundServer[]>>()
const app = createApp(pool, { ...options, aws: { listServers } })
beforeEach(() => void listServers.mockReset().mockResolvedValue([server(1), server(2, false)]))

let n = 0
const login = async (target = app) => {
  const agent = request.agent(target)
  await agent.post('/auth/signup').send({ email: `user${++n}@test.dev`, password: 'correct horse' })
  return agent
}
const create = async (agent: Awaited<ReturnType<typeof login>>) =>
  (await agent.post('/connections').send({ name: 'Production', region: 'us-east-1' })).body.connection

describe('AWS connections', () => {
  it('needs a login', async () => {
    expect((await request(app).get('/connections')).status).toBe(401)
    expect((await request(app).post('/connections').send({ name: 'x', region: 'us-east-1' })).status).toBe(401)
  })

  it('connects with a code and lists the servers', async () => {
    const agent = await login()
    const connection = await create(agent)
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
    const agent = await login()
    const { id, externalId } = await create(agent)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE, externalId: 'stolen', external_id: 'stolen' })
    expect(listServers.mock.calls[0]![0].externalId).toBe(externalId)
  })

  it('refuses broken codes without calling AWS', async () => {
    const agent = await login()
    const { id } = await create(agent)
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
    const agent = await login()
    const { id } = await create(agent)
    listServers.mockRejectedValue(new UserError(400, 'AWS refused access.'))
    const res = await agent.post(`/connections/${id}/connect`).send({ code: CODE })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('AWS refused access.')
    expect((await agent.get(`/connections/${id}`)).body.connection.status).toBe('pending')
  })

  it('refresh adds, updates and removes servers, and marks failures', async () => {
    const agent = await login()
    const { id } = await create(agent)
    expect((await agent.post(`/connections/${id}/refresh`)).status).toBe(400)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE })

    listServers.mockResolvedValue([server(2, true), server(3)])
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
    const [alice, bob] = [await login(), await login()]
    const { id } = await create(alice)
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

  it('deletes a connection', async () => {
    const agent = await login()
    const { id } = await create(agent)
    expect((await agent.delete(`/connections/${id}`)).status).toBe(204)
    expect((await agent.get(`/connections/${id}`)).status).toBe(404)
    expect((await agent.get('/connections/not-a-uuid')).status).toBe(404)
  })

  it('offers the demo only when it is switched on', async () => {
    expect((await (await login()).post('/connections/demo')).status).toBe(404)

    const demoApp = createApp(pool, { ...options, demo: { listServers: async () => [server(0)] } })
    const agent = await login(demoApp)
    await agent.post('/connections/demo')
    await agent.post('/connections/demo')
    const { body } = await agent.get('/connections')
    expect(body.connections).toHaveLength(1)
    expect(body.connections[0]).toMatchObject({ kind: 'demo', status: 'connected', servers: [{ online: true }] })
  })

  it('serves the AWS template', async () => {
    const res = await request(app).get('/connect-template.json')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.text).Resources).toHaveProperty('WhatBrokeRole')
  })
})
