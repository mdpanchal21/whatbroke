import type { Express } from 'express'
import request from 'supertest'
import type { AppOptions } from '../../src/app.js'
import type { FoundServer } from '../../src/aws/gateway.js'
import type { LogChunk } from '../../src/aws/log-output.js'

export const PASSWORD = 'correct horse'
export const ROLE_ARN = 'arn:aws:iam::123456789012:role/stack-WhatBrokeRole-AB12'
export const CODE = `whatbroke1|ap-south-1|${ROLE_ARN}|stack-ReadLog-XY|/var/log/app.log`

export const chunk = (lines: string[], extra: Partial<LogChunk> = {}): LogChunk => ({
  lines,
  cursor: { inode: '1', offset: '1' },
  start: '0',
  skippedBytes: 0,
  rotated: false,
  ...extra,
})

export const options: AppOptions = {
  aws: { listServers: async () => [], readLog: async () => chunk([]) },
  demo: null,
  principalArn: '',
  cookieSecure: false,
  mailer: null,
  appUrl: 'https://whatbroke.test',
}

/** A pretend EC2 server. The number makes its ID and name unique. */
export const fakeServer = (n: number, online = true): FoundServer => ({
  instanceId: `i-${String(n).padStart(17, '0')}`,
  name: `web-${n}`,
  online,
  lastSeenAt: new Date(),
})

let users = 0
/** Creates a new user and returns a browser-like client that stays logged in. */
export async function login(app: Express) {
  const agent = request.agent(app)
  const res = await agent.post('/auth/signup').send({ name: 'Test User', email: `user${++users}@test.dev`, password: PASSWORD })
  if (res.status !== 201) throw new Error(`Signup failed: ${res.text}`)
  return agent
}
export type Agent = Awaited<ReturnType<typeof login>>

/** Logs the same user in to another copy of the app, for example one with demo mode switched off. */
export async function sameUser(agent: Agent, otherApp: Express) {
  const { user } = (await agent.get('/auth/me')).body
  const other = request.agent(otherApp)
  await other.post('/auth/login').send({ email: user.email, password: PASSWORD })
  return other
}

export const createConnection = async (agent: Agent) =>
  (await agent.post('/connections').send({ name: 'Production', region: 'us-east-1' })).body.connection as {
    id: string
    externalId: string
  }

/** Creates a connection and finishes it with CODE. The app's fake AWS decides which servers it has. */
export async function connect(agent: Agent) {
  const { id, externalId } = await createConnection(agent)
  const res = await agent.post(`/connections/${id}/connect`).send({ code: CODE })
  return { id, externalId, serverId: res.body.connection.servers[0]?.id as string }
}
