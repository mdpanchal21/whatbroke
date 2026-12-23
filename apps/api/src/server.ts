import pg from 'pg'
import { createApp } from './app.js'
import { config } from './shared/config.js'
import { createDatabase } from './database/database.js'
import { awsGateway, demoGateway } from './aws/gateway.js'

const pool = new pg.Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 3000 })
// Without this, losing an idle database connection would crash the process.
pool.on('error', (err) => console.error('Idle database connection failed', err))

const app = createApp(createDatabase(pool), {
  aws: awsGateway(),
  demo: config.DEMO_MODE ? demoGateway(config.DEMO_LOG_FILE) : null,
  principalArn: config.WHATBROKE_PRINCIPAL_ARN,
  cookieSecure: config.COOKIE_SECURE,
})
const server = app.listen(config.PORT, () => {
  console.log(`API listening on port ${config.PORT}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => void pool.end().then(() => process.exit(0)))
  })
}
