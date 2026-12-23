import { afterAll, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'
import { createConnection, fakeServer, login, options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const principalArn = 'arn:aws:iam::123456789012:user/whatbroke-app'
const demo = { ...options.aws, listServers: async () => [fakeServer(1)] }
const app = createApp(db, { ...options, demo, principalArn })
const guide = (id: string) => `/connections/${id}/setup-guide.pdf`

describe('GET /connections/:id/setup-guide.pdf', () => {
  it('downloads a PDF', async () => {
    const agent = await login(app)
    const { id } = await createConnection(agent)
    const res = await agent.get(guide(id))
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toContain('whatbroke-setup-guide.pdf')
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-')
  })

  it("does not give out another user's guide", async () => {
    const { id } = await createConnection(await login(app))
    const res = await (await login(app)).get(guide(id))
    expect(res.status).toBe(404)
  })

  it('explains why there is no guide for the demo, or before the app has an AWS identity', async () => {
    const agent = await login(app)
    const { id } = (await agent.post('/connections/demo')).body.connection
    expect((await agent.get(guide(id))).status).toBe(400)

    const noIdentity = createApp(db, options)
    const other = await login(noIdentity)
    const connection = await createConnection(other)
    expect((await other.get(guide(connection.id))).status).toBe(409)
  })
})
