// A small app that writes a log file, so there is something to watch.
import { createWriteStream } from 'node:fs'
import { createServer } from 'node:http'

const LOG_FILE = process.env.LOG_FILE ?? '/var/log/whatbroke-demo/app.log'
const PORT = Number(process.env.PORT ?? 8000)
// Local only by default: the EC2 needs no open ports.
const HOST = process.env.HOST ?? '127.0.0.1'

const out = createWriteStream(LOG_FILE, { flags: 'a' })
out.on('error', (err) => {
  console.error(`Cannot write ${LOG_FILE}: ${err.message}`)
  process.exit(1)
})
const log = (level, message, done) => out.write(`${new Date().toISOString()} ${level} ${message}\n`, done)

const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>Demo app</title>
<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">
<h1>Demo app</h1><p>Each button writes to the log file.</p>
<form method="post"><button formaction="/order">Place an order</button>
<button formaction="/break">Break it (error)</button>
<button formaction="/crash">Crash it (app stops)</button></form>`

function chargeCard(order) {
  return order.card.number // order.card is missing, so this throws a real error
}

createServer((req, res) => {
  const reply = (status, text) => {
    log('INFO', `${req.method} ${req.url} ${status}`)
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(text)
  }
  if (req.method === 'GET' && req.url === '/') return reply(200, page)
  if (req.method !== 'POST') return reply(404, 'Not found\n')

  if (req.url === '/order') {
    log('INFO', `Order ${Date.now()} placed`)
    return reply(200, 'Order placed\n')
  }
  if (req.url === '/break') {
    try {
      chargeCard({ id: Date.now() })
    } catch (err) {
      log('ERROR', err.stack)
      return reply(500, 'Something broke. Check the logs.\n')
    }
  }
  if (req.url === '/crash') {
    res.end('Crashing\n')
    return log('FATAL', new Error('Database connection lost').stack, () => process.exit(1))
  }
  reply(404, 'Not found\n')
}).listen(PORT, HOST, () => log('INFO', `Demo app started on port ${PORT}`))

setInterval(() => log('INFO', `Health check ok, memory ${Math.round(process.memoryUsage().rss / 1e6)} MB`), 5000)
