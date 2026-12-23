// Sends one test email with the settings in .env.
import { config } from '../src/shared/config.js'
import { createMailer } from '../src/shared/mailer.js'

const to = process.argv[2]
const mailer = createMailer(config)
if (!to || !mailer) {
  console.error(to ? 'SMTP_HOST is empty in .env' : 'Usage: npm run check:email -w apps/api -- YOUR_EMAIL')
  process.exit(2)
}
try {
  await mailer.send({ to, subject: 'WhatBroke test email', text: 'Your email settings work.' })
  console.log('Sent. Check your inbox, and the spam folder.')
} catch (err) {
  console.error((err as Error).message)
  console.error('EAUTH: wrong user or password. ESOCKET, ECONNECTION or ETIMEDOUT: wrong host or port.')
  process.exitCode = 1
}
