import { createTransport } from 'nodemailer'
import type { config } from './config.js'

export type Email = { to: string; subject: string; text: string }
/** Null when no email account is set in .env. The rest of the app works without it. */
export type Mailer = { send(email: Email): Promise<void> } | null

type MailSettings = Pick<typeof config, 'SMTP_HOST' | 'SMTP_PORT' | 'SMTP_USER' | 'SMTP_PASSWORD' | 'MAIL_FROM'>

export function createMailer(settings: MailSettings): Mailer {
  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: user, SMTP_PASSWORD: pass, MAIL_FROM } = settings
  if (!host) return null
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: true, // never send the password or an email without encryption
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  })
  const from = MAIL_FROM || { name: 'WhatBroke', address: user }
  return {
    async send(email) {
      try {
        await transport.sendMail({ from, ...email })
      } catch (err) {
        // The original error can contain the user's email address, so only its codes are kept.
        const { code, responseCode } = err as { code?: string; responseCode?: number }
        // eslint-disable-next-line preserve-caught-error -- it would print that address in our logs
        throw new Error(`Sending an email failed: ${[code, responseCode].filter(Boolean).join(' ') || 'unknown reason'}`)
      }
    },
  }
}
