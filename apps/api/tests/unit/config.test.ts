import { describe, expect, it } from 'vitest'
import { configSchema, describeProblems } from '../../src/shared/config.js'

const DATABASE_URL = 'postgres://x'

describe('settings', () => {
  it('uses safe defaults', () => {
    expect(configSchema.parse({ DATABASE_URL })).toEqual({
      PORT: 4100,
      DATABASE_URL,
      COOKIE_SECURE: false,
      WHATBROKE_PRINCIPAL_ARN: '',
      DEMO_MODE: false,
      DEMO_LOG_FILE: '',
      APP_URL: 'http://localhost:3100',
      SMTP_HOST: '',
      SMTP_PORT: 587,
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      MAIL_FROM: '',
    })
  })

  it('understands "false" as off', () => {
    expect(configSchema.parse({ DATABASE_URL, DEMO_MODE: 'false', COOKIE_SECURE: 'true' })).toMatchObject({
      DEMO_MODE: false,
      COOKIE_SECURE: true,
    })
  })

  it.each([
    ['no database', {}],
    ['a port that is not a number', { DATABASE_URL, PORT: 'abc' }],
    ['an email account without a password', { DATABASE_URL, SMTP_HOST: 'smtp.test', SMTP_USER: 'a@test.dev' }],
    ['an email account without a sender', { DATABASE_URL, SMTP_HOST: 'smtp.test', SMTP_USER: 'apikey', SMTP_PASSWORD: 'x' }],
    ['a website address that is not a link', { DATABASE_URL, APP_URL: 'javascript:alert(1)' }],
    ['a broken ARN', { DATABASE_URL, WHATBROKE_PRINCIPAL_ARN: 'my-user' }],
  ])('refuses to start with %s', (_, env) => {
    expect(() => configSchema.parse(env)).toThrow()
  })

  it('names each wrong setting without repeating its value', () => {
    const { error } = configSchema.safeParse({ DATABASE_URL, WHATBROKE_PRINCIPAL_ARN: 'my-secret', DEMO_MODE: 'maybe' })
    const message = describeProblems(error!)
    expect(message).toContain('WHATBROKE_PRINCIPAL_ARN must look like arn:aws:iam::')
    expect(message).toContain('DEMO_MODE must be true or false')
    expect(message).not.toContain('my-secret')
  })
})
