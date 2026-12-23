import { fileURLToPath } from 'node:url'
import cookieParser from 'cookie-parser'
import { sql } from 'drizzle-orm'
import express from 'express'
import helmet from 'helmet'
import type { Database } from './database/database.js'
import { requireUser } from './modules/auth/auth.middleware.js'
import { authRoutes } from './modules/auth/auth.routes.js'
import { createAuthService, type AuthOptions } from './modules/auth/auth.service.js'
import { connectionsRoutes } from './modules/connections/connections.routes.js'
import { createConnectionsService, type ConnectionOptions } from './modules/connections/connections.service.js'
import { problemsRoutes } from './modules/problems/problems.routes.js'
import { createProblemsService } from './modules/problems/problems.service.js'
import { createSavedLogsService } from './modules/saved-logs/saved-logs.service.js'
import { serversRoutes } from './modules/servers/servers.routes.js'
import { createServersService } from './modules/servers/servers.service.js'
import { errorHandler, logError, UserError } from './shared/errors.js'

const TEMPLATE = fileURLToPath(new URL('../../../aws/connect-template.json', import.meta.url))

type ServiceOptions = ConnectionOptions & AuthOptions
export type AppOptions = ServiceOptions & { cookieSecure: boolean }

/** Everything the app can do, without the web part. The background worker uses the same services. */
export const createServices = (db: Database, options: ServiceOptions) => ({
  auth: createAuthService(db, options),
  connections: createConnectionsService(db, options),
  savedLogs: createSavedLogsService(db),
  servers: createServersService(db, options),
  problems: createProblemsService(db),
})
export type Services = ReturnType<typeof createServices>

export function createApp(db: Database, options: AppOptions, services: Services = createServices(db, options)) {
  const { auth, connections, savedLogs, servers, problems } = services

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
  app.use('/auth', authRoutes(auth, options))
  app.use('/connections', requireUser(auth), connectionsRoutes(connections, savedLogs, options))
  app.use('/servers', requireUser(auth), serversRoutes(servers, savedLogs))
  app.use('/problems', requireUser(auth), problemsRoutes(problems))

  app.use(() => {
    throw new UserError(404, 'Not found')
  })
  app.use(errorHandler)
  return app
}
