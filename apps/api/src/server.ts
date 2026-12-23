import pg from 'pg'
import { createApp, createServices } from './app.js'
import { config } from './shared/config.js'
import { createDatabase } from './database/database.js'
import { createLogSaver } from './modules/saved-logs/log-saver.js'
import { deleteExpired } from './modules/saved-logs/saved-logs.service.js'
import { logError } from './shared/errors.js'
import { createMailer } from './shared/mailer.js'
import { awsGateway, demoGateway } from './aws/gateway.js'

const pool = new pg.Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 3000 })
// Without this, losing an idle database connection would crash the process.
pool.on('error', (err) => console.error('Idle database connection failed', err))

const db = createDatabase(pool)

const cleanUp = () => void deleteExpired(db).catch(logError)
cleanUp()
setInterval(cleanUp, 60 * 60 * 1000).unref()

const options = {
  aws: awsGateway(),
  demo: config.DEMO_MODE ? demoGateway(config.DEMO_LOG_FILE) : null,
  principalArn: config.WHATBROKE_PRINCIPAL_ARN,
  cookieSecure: config.COOKIE_SECURE,
  mailer: createMailer(config),
  appUrl: config.APP_URL,
}
const services = createServices(db, options)
const app = createApp(db, options, services)
const logSaver = createLogSaver(db, services, { demo: options.demo !== null })
logSaver.start()

const server = app.listen(config.PORT, () => {
  console.log(`API listening on port ${config.PORT}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    const saverStopped = logSaver.stop()
    server.close(() => void saverStopped.then(() => pool.end()).then(() => process.exit(0)))
  })
}
