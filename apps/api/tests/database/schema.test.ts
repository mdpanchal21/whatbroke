import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { awsConnections, servers, users } from '../../src/database/schema.js'
import { createTestDatabase } from '../helpers/database.js'

const { db, close } = await createTestDatabase()
afterAll(close)

const addUser = async (email: string) => (await db.insert(users).values({ email, passwordHash: 'x' }).returning())[0]!.id
const addConnection = async (userId: string) =>
  (await db.insert(awsConnections).values({ userId, name: 'prod', region: 'ap-south-1' }).returning())[0]!.id
const addServer = async (userId: string, connectionId: string, instanceId = 'i-0123456789abcdef0') =>
  (await db.insert(servers).values({ userId, connectionId, instanceId }).returning())[0]!.id
const change = (id: string, values: Partial<typeof awsConnections.$inferInsert>) =>
  db.update(awsConnections).set(values).where(eq(awsConnections.id, id))
const FOREIGN_KEY = { cause: { code: '23503' } }
const CHECK = { cause: { code: '23514' } }

describe('database', () => {
  it("refuses to attach a server to another user's connection", async () => {
    const [alice, bob] = [await addUser('alice@test.dev'), await addUser('bob@test.dev')]
    const connection = await addConnection(alice)
    await expect(addServer(bob, connection)).rejects.toMatchObject(FOREIGN_KEY)
    await expect(addServer(alice, connection)).resolves.toBeTruthy()
  })

  it('deletes everything a user owns with the user', async () => {
    const user = await addUser('carol@test.dev')
    await addServer(user, await addConnection(user))
    await db.delete(users).where(eq(users.id, user))
    expect(await db.$count(awsConnections, eq(awsConnections.userId, user))).toBe(0)
    expect(await db.$count(servers, eq(servers.userId, user))).toBe(0)
  })

  it('refuses bad values, even if app code lets them through', async () => {
    const user = await addUser('dave@test.dev')
    const connection = await addConnection(user)
    await expect(change(connection, { roleArn: 'not-an-arn' })).rejects.toMatchObject(CHECK)
    await expect(change(connection, { status: 'connected' })).rejects.toMatchObject(CHECK)
    await expect(change(connection, { name: '' })).rejects.toMatchObject(CHECK)
    await expect(change(connection, { logPath: 'app.log' })).rejects.toMatchObject(CHECK)
    await expect(change(connection, { kind: 'other' as 'aws' })).rejects.toMatchObject(CHECK)
    await expect(change(connection, { status: 'other' as 'error' })).rejects.toMatchObject(CHECK)
    await expect(addServer(user, connection, 'mi-123')).rejects.toMatchObject(CHECK)
    await expect(addUser('Upper@test.dev')).rejects.toMatchObject(CHECK)
  })
})
