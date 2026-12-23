import { DrizzleQueryError } from 'drizzle-orm'
import { expect, it, vi } from 'vitest'
import { logError } from '../../src/shared/errors.js'

it('logs a failed query without its values, because they can be private', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  logError(new DrizzleQueryError('insert into users values ($1)', ['private@test.dev'], new Error('connection lost')))
  const printed = log.mock.calls
    .flat()
    .map((x) => (x instanceof Error ? `${x.stack}` : String(x)))
    .join(' ')
  log.mockRestore()
  expect(printed).toContain('insert into users')
  expect(printed).toContain('connection lost')
  expect(printed).not.toContain('private@test.dev')
})
