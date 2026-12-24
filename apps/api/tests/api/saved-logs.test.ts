import { asc, eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app.js'
import type { Gateway } from '../../src/aws/gateway.js'
import { FIRST_READ, type Cursor, type LogChunk } from '../../src/aws/log-output.js'
import { awsConnections, savedLogLines, savedLogPositions } from '../../src/database/schema.js'
import { createSavedLogsService, deleteExpired, type Source } from '../../src/modules/saved-logs/saved-logs.service.js'
import { chunk, CODE, connect, createConnection, fakeServer, login, options } from '../helpers/app.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const readLog = vi.fn<Gateway['readLog']>()
const app = createApp(db, { ...options, aws: { listServers: async () => [fakeServer(1)], readLog } })
beforeEach(() => void readLog.mockReset().mockResolvedValue(chunk(['old line'])))

const saved = async (connectionId: string) =>
  (await db.select().from(savedLogLines).where(eq(savedLogLines.connectionId, connectionId)).orderBy(asc(savedLogLines.id))).map(
    (l) => l.text,
  )
const at = (offset: number): Cursor => ({ inode: '7', offset: String(offset) })

/** A connected server with saving on. */
async function setup(limits: { maxBytes?: number; trimEvery?: number } = {}) {
  const agent = await login(app)
  const { id, serverId } = await connect(agent)
  const { userId } = (await db.query.awsConnections.findFirst({ where: eq(awsConnections.id, id) }))!
  const service = createSavedLogsService(db, limits)
  await service.setSaving({ id, userId }, { enabled: true })
  const source: Source = { userId, connectionId: id, instanceId: fakeServer(1).instanceId, documentName: 'stack-ReadLog-XY' }
  const read = vi.fn<(cursor: Cursor) => Promise<LogChunk>>()
  const save = async (lines: string[], offset: number, extra: Partial<LogChunk> = {}) => {
    read.mockResolvedValueOnce(chunk(lines, { cursor: at(offset), ...extra }))
    await service.save(source, read)
  }
  return { agent, id, serverId, userId, service, source, read, save }
}

describe('PUT /connections/:id/save-logs', () => {
  it('is off for a new connection, and then nothing is stored', async () => {
    const agent = await login(app)
    const { id, serverId } = await connect(agent)
    expect((await agent.get(`/connections/${id}`)).body).toMatchObject({ connection: { saveLogs: false }, saved: { lines: 0 } })
    await agent.get(`/servers/${serverId}/log`)
    expect(readLog).toHaveBeenCalledTimes(1)
    expect(await db.$count(savedLogPositions, eq(savedLogPositions.connectionId, id))).toBe(0)
  })

  it('can already be chosen while connecting, but must be a clear yes', async () => {
    const agent = await login(app)
    const connectWith = async (saveLogs?: unknown) => {
      const { id } = await createConnection(agent)
      const res = await agent.post(`/connections/${id}/connect`).send({ code: CODE, saveLogs })
      return res.body.connection?.saveLogs ?? res.status
    }
    expect(await connectWith(true)).toBe(true)
    expect(await connectWith(false)).toBe(false)
    expect(await connectWith()).toBe(false)
    expect(await connectWith('yes')).toBe(400)
  })

  it('turns on, and the log page itself still saves nothing', async () => {
    const agent = await login(app)
    const { id, serverId } = await connect(agent)
    expect((await agent.put(`/connections/${id}/save-logs`).send({ enabled: true })).status).toBe(204)
    expect((await agent.get(`/connections/${id}`)).body.connection.saveLogs).toBe(true)
    await agent.get(`/servers/${serverId}/log`)
    expect(readLog).toHaveBeenCalledTimes(1)
    expect(await saved(id)).toEqual([])
  })

  it.each([
    [true, ['new']],
    [false, []],
  ])('turning off with keep: %s leaves %j', async (keep, left) => {
    const { agent, id, save } = await setup()
    await save(['old'], 1)
    await save(['new'], 2)
    expect((await agent.get(`/connections/${id}`)).body.saved.lines).toBe(1)
    expect((await agent.put(`/connections/${id}/save-logs`).send({ enabled: false, keep })).status).toBe(204)
    expect((await agent.get(`/connections/${id}`)).body.connection.saveLogs).toBe(false)
    expect(await saved(id)).toEqual(left)

    await save(['too late'], 3)
    expect(await saved(id)).toEqual(left)
  })

  it('refuses to turn off without an answer about the saved logs', async () => {
    const { agent, id, save } = await setup()
    await save([], 1)
    await save(['new'], 2)
    for (const body of [{ enabled: false }, { enabled: false, keep: 'no' }, { enabled: 'yes' }, {}]) {
      expect((await agent.put(`/connections/${id}/save-logs`).send(body)).status).toBe(400)
    }
    expect(await saved(id)).toEqual(['new'])
  })

  it("can't change or count another user's saved logs", async () => {
    const { id, save } = await setup()
    await save([], 1)
    await save(['private'], 2)
    const bob = await login(app)
    expect((await bob.put(`/connections/${id}/save-logs`).send({ enabled: false, keep: false })).status).toBe(404)
    expect((await bob.get(`/connections/${id}`)).status).toBe(404)
    expect(await saved(id)).toEqual(['private'])
  })

  it('deletes saved logs with their connection', async () => {
    const { agent, id, save } = await setup()
    await save([], 1)
    await save(['new'], 2)
    expect((await agent.delete(`/connections/${id}`)).status).toBe(204)
    expect(await saved(id)).toEqual([])
  })
})

describe('/servers/:id/saved-log', () => {
  const texts = (res: { body: { lines: { text: string }[] } }) => res.body.lines.map((l) => l.text)

  it('shows saved lines from old to new, 200 at a time', async () => {
    const { agent, serverId, save } = await setup()
    await save([], 1)
    await save(
      Array.from({ length: 450 }, (_, i) => `line ${i}`),
      2,
    )
    const path = `/servers/${serverId}/saved-log`
    const first = await agent.get(path)
    expect(first.body).toMatchObject({ saving: true, hasOlder: true })
    expect(first.body.lines[0]).toEqual({
      id: expect.any(Number),
      text: 'line 250',
      notice: false,
      savedAt: expect.any(String),
    })
    expect(first.headers['cache-control']).toBe('no-store')
    const second = await agent.get(path).query({ before: first.body.lines[0].id })
    const third = await agent.get(path).query({ before: second.body.lines[0].id })
    expect([second.body.hasOlder, third.body.hasOlder]).toEqual([true, false])
    expect([...texts(third), ...texts(second), ...texts(first)]).toEqual(Array.from({ length: 450 }, (_, i) => `line ${i}`))
  })

  it('searches text as it is written, in any case, without our own notes', async () => {
    const { agent, serverId, save } = await setup()
    await save([], 1)
    await save(['100% Error', '100 errors', 'a_b', "it's \\d"], 2, { rotated: true })
    const search = async (text: string) => texts(await agent.get(`/servers/${serverId}/saved-log`).query({ search: text }))
    expect(await search('ERROR')).toEqual(['100% Error', '100 errors'])
    expect(await search('100%')).toEqual(['100% Error'])
    expect(await search('_')).toEqual(['a_b'])
    expect(await search("' OR 1=1 --")).toEqual([])
    expect(await search("'s \\d")).toEqual(["it's \\d"])
    expect(await search('replaced')).toEqual([])
    expect(await search(' ')).toHaveLength(5)
  })

  it('filters by time', async () => {
    const { agent, id, serverId, save } = await setup()
    await save([], 1)
    await save(['earlier'], 2)
    await db
      .update(savedLogLines)
      .set({ savedAt: sql`now() - interval '2 hours'` })
      .where(eq(savedLogLines.connectionId, id))
    await save(['now'], 3)
    const within = async (hours: number) => texts(await agent.get(`/servers/${serverId}/saved-log`).query({ hours }))
    expect([await within(1), await within(6)]).toEqual([['now'], ['earlier', 'now']])
  })

  it('refuses bad filters', async () => {
    const { agent, serverId } = await setup()
    for (const query of [
      { hours: 0 },
      { hours: 169 },
      { hours: 'x' },
      { before: -1 },
      { before: '1; DROP TABLE users' },
      { search: 'x'.repeat(201) },
      { search: 'a\0b' },
    ]) {
      expect((await agent.get(`/servers/${serverId}/saved-log`).query(query)).status, JSON.stringify(query)).toBe(400)
    }
  })

  it('still shows logs that were kept after saving was turned off', async () => {
    const { agent, id, serverId, save } = await setup()
    await save([], 1)
    await save(['kept'], 2)
    await agent.put(`/connections/${id}/save-logs`).send({ enabled: false, keep: true })
    const res = await agent.get(`/servers/${serverId}/saved-log`)
    expect([res.body.saving, texts(res)]).toEqual([false, ['kept']])
  })

  it('deletes the lines of this server only, and saving goes on', async () => {
    const { agent, id, serverId, source, service, save } = await setup()
    const other = { ...source, instanceId: fakeServer(2).instanceId }
    await service.save(other, async () => chunk([], { cursor: at(1) }))
    await service.save(other, async () => chunk(['other server'], { cursor: at(2) }))
    await save([], 1)
    await save(['gone'], 2)
    expect((await agent.delete(`/servers/${serverId}/saved-log`)).status).toBe(204)
    expect(await saved(id)).toEqual(['other server'])
    await save(['after'], 3)
    expect(texts(await agent.get(`/servers/${serverId}/saved-log`))).toEqual(['after'])
  })

  it("never shows or deletes another user's saved lines", async () => {
    const { id, serverId, save } = await setup()
    await save([], 1)
    await save(['private'], 2)
    const bob = await login(app)
    for (const method of ['get', 'delete'] as const) {
      const res = await bob[method](`/servers/${serverId}/saved-log`)
      expect([res.status, res.text.includes('private')]).toEqual([404, false])
    }
    expect(await saved(id)).toEqual(['private'])
  })
})

describe('saving', () => {
  it('continues from the last position, hides secrets, and notes gaps', async () => {
    const { id, read, save } = await setup()
    await save(['old'], 10)
    await save(['password=hunter2'], 20)
    await save(['after'], 30, { skippedBytes: 2048, rotated: true })
    expect(read.mock.calls).toEqual([[FIRST_READ], [at(10)], [at(20)]])
    expect(await saved(id)).toEqual([
      'password=[hidden]',
      'The log file was replaced or emptied',
      expect.stringContaining('2 KB skipped'),
      'after',
    ])
  })

  it('saves a line once, even when two processes read it at the same time', async () => {
    const { id, source, save } = await setup()
    await save([], 10)
    // Both wait until both have started, so they really read the same part.
    let started = 0
    const read = vi.fn(async (_from: Cursor) => {
      started++
      await vi.waitFor(() => expect(started).toBe(2))
      return chunk(['once'], { cursor: at(20) })
    })
    await Promise.all([1, 2].map(() => createSavedLogsService(db).save(source, read)))
    expect(read.mock.calls).toEqual([[at(10)], [at(10)]])
    expect(await saved(id)).toEqual(['once'])
  })

  it('does not store a read that finishes after saving was turned off', async () => {
    const { id, userId, service, source, save } = await setup()
    await save([], 10)
    let finish!: (c: LogChunk) => void
    const saving = service.save(source, () => new Promise((resolve) => (finish = resolve)))
    await vi.waitFor(() => expect(finish).toBeTruthy())
    await service.setSaving({ id, userId }, { enabled: false, keep: false })
    finish(chunk(['late'], { cursor: at(20) }))
    await saving
    expect(await saved(id)).toEqual([])
  })

  it('does not copy lines written while it was off, or an old part of a new log', async () => {
    const { agent, id, userId, service, read, save } = await setup()
    await save([], 10)
    await service.setSaving({ id, userId }, { enabled: false, keep: true })
    await service.setSaving({ id, userId }, { enabled: true })
    await save(['written while off'], 20)
    expect(read.mock.lastCall).toEqual([FIRST_READ])

    // The same code again changes nothing, so no line is missed.
    await agent.post(`/connections/${id}/connect`).send({ code: CODE })
    await save([], 30)
    expect(read.mock.lastCall).toEqual([at(20)])

    await agent
      .post(`/connections/${id}/connect`)
      .send({ code: CODE.replace('ReadLog-XY', 'ReadLog-ZZ').replace('app.log', 'new.log') })
    await save(['old part'], 40)
    expect(read.mock.lastCall).toEqual([FIRST_READ])
    expect(await saved(id)).toEqual([])
  })

  it('keeps the saved lines when the log path changes, and says where the new log starts', async () => {
    const { agent, id, source, service, save } = await setup()
    await save([], 1)
    await save(['from the old log'], 2)
    const code = CODE.replace('ReadLog-XY', 'ReadLog-ZZ').replace('app.log', 'new.log')
    await agent.post(`/connections/${id}/connect`).send({ code })
    const next = (lines: string[], offset: number) =>
      service.save({ ...source, documentName: 'stack-ReadLog-ZZ' }, async () => chunk(lines, { cursor: at(offset) }))
    await next(['was already in the new log'], 1)
    await next(['from the new log'], 2)
    expect(await saved(id)).toEqual(['from the old log', 'The log file was changed to /var/log/new.log', 'from the new log'])
  })

  it('goes on where it stopped when only the read command was updated', async () => {
    const { agent, id, source, service, save } = await setup()
    await save([], 1)
    await save(['before'], 2)
    await agent.post(`/connections/${id}/connect`).send({ code: CODE.replace('ReadLog-XY', 'ReadLog-ZZ') })
    const read = vi.fn(async () => chunk(['after'], { cursor: at(3) }))
    await service.save({ ...source, documentName: 'stack-ReadLog-ZZ' }, read)
    expect(read).toHaveBeenCalledWith(at(2))
    expect(await saved(id)).toEqual(['before', 'after'])
  })

  it('drops a read of the old log path when the user connected again meanwhile', async () => {
    const { id, source, service } = await setup()
    await service.save({ ...source, documentName: 'an-older-document' }, async () => chunk([], { cursor: at(10) }))
    expect(await db.$count(savedLogPositions, eq(savedLogPositions.connectionId, id))).toBe(0)
  })

  it('deletes the oldest lines of a server above its size limit', async () => {
    const { id, save } = await setup({ maxBytes: 10, trimEvery: 1 })
    await save([], 1)
    await save(['aaaa', 'bbbb', 'cccc'], 2) // 5 bytes each, with the line end
    expect(await saved(id)).toEqual(['bbbb', 'cccc'])
  })

  it('deletes lines after 7 days', async () => {
    const { id, save } = await setup()
    await save([], 1)
    await save(['old', 'recent'], 2)
    const age = (text: string, days: number) =>
      db
        .update(savedLogLines)
        .set({ savedAt: sql`now() - make_interval(days => ${days})` })
        .where(eq(savedLogLines.text, text))
    await age('old', 8)
    await age('recent', 6)
    await deleteExpired(db)
    expect(await saved(id)).toEqual(['recent'])
  })
})
