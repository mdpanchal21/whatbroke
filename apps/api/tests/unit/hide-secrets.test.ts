import { describe, expect, it } from 'vitest'
import { hideSecrets } from '../../src/modules/saved-logs/hide-secrets.js'

const AWS_KEY = 'AKIA' + 'IOSFODNN7EXAMPLE' // split, so secret scanners don't report this file

describe('hiding secrets', () => {
  it.each([
    ['login password=hunter2 ok', 'login password=[hidden] ok'],
    ['DB_PASSWORD: hunter2', 'DB_PASSWORD: [hidden]'],
    ['{"user":"a","password":"two words","n":1}', '{"user":"a","password":"[hidden]","n":1}'],
    ["{ apiKey: 'abc\\'def', n: 1 }", "{ apiKey: '[hidden]', n: 1 }"],
    ['GET /reset?token=abc123&page=2', 'GET /reset?token=[hidden]&page=2'],
    ['Authorization: Bearer abc.def-123', 'Authorization: Bearer [hidden]'],
    ['Cookie: session=abc; other=def', 'Cookie: [hidden]'],
    ['postgres://app:hunter2@db:5432/shop', 'postgres://app:[hidden]@db:5432/shop'],
    [`using ${AWS_KEY} now`, 'using [hidden] now'],
    ['jwt eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl end', 'jwt [hidden] end'],
    ['-----BEGIN RSA PRIVATE KEY-----', '[hidden]'],
    ['A'.repeat(64), '[hidden]'],
    ['mail to jane.doe+x@example.co.uk failed', 'mail to [email hidden] failed'],
  ])('%s', (line, expected) => expect(hideSecrets(line)).toBe(expected))

  it('leaves no part of a password in JSON inside JSON', () => {
    expect(hideSecrets(String.raw`{"body":"{\"password\":\"hunter2\"}"}`)).not.toContain('hunter2')
  })

  it.each([
    '2026-12-23T10:37:13.891Z ERROR TypeError: Cannot read properties of undefined',
    '    at chargeCard (file:///demo/server.js:25:21)',
    'GET /orders?page=2 200 12ms',
    'user logged in with a password',
  ])('leaves a normal line alone: %s', (line) => expect(hideSecrets(line)).toBe(line))

  it('stays fast on very long, awkward lines', () => {
    const started = performance.now()
    for (const part of ['a', 'token', 'password=', 'eyJaaaaa-', 'a@', 'a.b-', '://a:', 'secret"', ' ', 'cookie', "pwd='"]) {
      hideSecrets(part.repeat(Math.ceil(20_000 / part.length)))
    }
    expect(performance.now() - started).toBeLessThan(2_000)
  })
})
