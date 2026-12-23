import { createServer, type AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createMailer } from '../../src/shared/mailer.js'

const settings = { SMTP_HOST: '127.0.0.1', SMTP_PORT: 587, SMTP_USER: 'me@test.dev', SMTP_PASSWORD: 'secret-pass', MAIL_FROM: '' }

describe('sending email', () => {
  it('is off without a host', () => {
    expect(createMailer({ ...settings, SMTP_HOST: '' })).toBeNull()
  })

  it('refuses a mail server without encryption, and keeps private values out of the error', async () => {
    let received = ''
    const server = createServer((socket) => {
      socket.write('220 test\r\n')
      socket.on('data', (data) => {
        received += data
        socket.write(String(data).startsWith('EHLO') ? '250 AUTH PLAIN LOGIN\r\n' : '500 no\r\n')
      })
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const mailer = createMailer({ ...settings, SMTP_PORT: (server.address() as AddressInfo).port })!
    const error = await mailer.send({ to: 'user@test.dev', subject: 'Hi', text: 'private' }).catch((e: Error) => e.message)
    server.close()
    expect(error).toMatch(/^Sending an email failed: E\w+/)
    expect(error).not.toMatch(/test\.dev|secret/)
    expect(received).toContain('STARTTLS')
    expect(received).not.toMatch(/AUTH|MAIL FROM/)
  })
})
