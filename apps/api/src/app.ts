import { fileURLToPath } from 'node:url'
import cookieParser from 'cookie-parser'
import { sql } from 'drizzle-orm'
import express from 'express'
import helmet from 'helmet'
import { authRouter, requireUser } from './auth/routes.js'
import { connectionsRouter, type ConnectionOptions } from './connections/routes.js'
import type { Database } from './database/database.js'
import { errorHandler, logError, UserError } from './errors.js'
import { serversRouter } from './servers/routes.js'

const TEMPLATE = fileURLToPath(new URL('../../../aws/connect-template.json', import.meta.url))

export type AppOptions = ConnectionOptions & { cookieSecure: boolean }

export function createApp(db: Database, options: AppOptions) {
  const app = express()
  // Security headers. Browsers may only be told "always use HTTPS" when the site really has HTTPS.
  app.use(helmet({ strictTransportSecurity: options.cookieSecure }))
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser())

  app.get('/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`)
      res.json({ api: 'ok', database: 'ok' })
    } catch (err) {
      logError(err)
      res.status(503).json({ api: 'ok', database: 'down' })
    }
  })

  app.get('/connect-template.json', (_req, res) => res.download(TEMPLATE))
  app.use('/auth', authRouter(db, options))
  app.use('/connections', requireUser(db), connectionsRouter(db, options))
  app.use('/servers', requireUser(db), serversRouter(db, options))

  app.use(() => {
    throw new UserError(404, 'Not found')
  })
  app.use(errorHandler)
  return app
}
