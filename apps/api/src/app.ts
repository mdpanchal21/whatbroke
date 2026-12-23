import { fileURLToPath } from 'node:url'
import cookieParser from 'cookie-parser'
import express from 'express'
import type { Pool } from 'pg'
import { authRouter, requireUser } from './auth.js'
import { connectionsRouter, type ConnectionOptions } from './connections.js'
import { errorHandler, UserError } from './errors.js'
import { serversRouter } from './servers.js'

const TEMPLATE = fileURLToPath(new URL('../../../aws/connect-template.json', import.meta.url))

export type AppOptions = ConnectionOptions & { cookieSecure: boolean }

export function createApp(pool: Pool, options: AppOptions) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1')
      res.json({ api: 'ok', database: 'ok' })
    } catch (err) {
      console.error('Health check: database error', err)
      res.status(503).json({ api: 'ok', database: 'down' })
    }
  })

  app.get('/connect-template.json', (_req, res) => res.download(TEMPLATE))
  app.use('/auth', authRouter(pool, options))
  app.use('/connections', requireUser(pool), connectionsRouter(pool, options))
  app.use('/servers', requireUser(pool), serversRouter(pool, options))

  app.use(() => {
    throw new UserError(404, 'Not found')
  })
  app.use(errorHandler)
  return app
}
