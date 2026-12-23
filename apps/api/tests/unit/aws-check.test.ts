import { describe, expect, it } from 'vitest'
import { checkAws, type CheckInput } from '../../src/aws/aws-check.js'
import { chunk } from '../helpers/app.js'

const named = (name: string) => Object.assign(new Error(name), { name })
const details = { region: 'ap-south-1', roleArn: 'arn:aws:iam::123456789012:role/x', documentName: 'our-doc', logPath: '/a.log' }
type Sent = {
  constructor: { name: string }
  input: { DocumentName?: string; InstanceIds?: string[]; Parameters?: Record<string, string[]> }
}

/** Behaves like a correctly limited AWS role. `allow` opens one hole. */
const run = (allow?: (c: Sent, externalId?: string) => boolean, extra: Partial<CheckInput> = {}) =>
  checkAws({
    details,
    externalId: 'right',
    taggedServer: 'i-tagged',
    untaggedServer: 'i-untagged',
    readLog: async () => chunk(['a']),
    makeClient: (externalId) =>
      ({
        send: async (c: Sent) => {
          if (allow?.(c, externalId)) return {}
          if (externalId !== 'right') throw named('AccessDenied')
          if (c.input.DocumentName !== 'our-doc' || c.input.InstanceIds?.[0] !== 'i-tagged') throw named('AccessDeniedException')
          if (!/^\d+$/.test(c.input.Parameters!.Inode![0]!)) throw named('InvalidParameters')
          return {}
        },
      }) as never,
    ...extra,
  })
const failures = async (r: ReturnType<typeof run>) => (await r).filter((c) => c.result === 'FAIL').map((c) => c.name)

describe('AWS permission check', () => {
  it('passes when the role is limited correctly', async () => {
    const results = await run()
    expect(results).toHaveLength(7)
    expect(results.every((r) => r.result === 'pass')).toBe(true)
  })

  it.each([
    ['Cannot run any other command', (c: Sent) => c.input.DocumentName === 'AWS-RunShellScript'],
    ['Cannot put shell code in the input', (c: Sent) => !!c.input.Parameters?.Inode?.[0]?.includes(';')],
    ['Cannot read an untagged server', (c: Sent) => c.input.InstanceIds?.[0] === 'i-untagged'],
    ['Cannot list commands run by others', (c: Sent) => c.constructor.name === 'ListCommandsCommand'],
    ['Cannot use the role without the external ID', (_: Sent, id?: string) => id === undefined],
    ['Cannot use the role with a wrong external ID', (_: Sent, id?: string) => id?.startsWith('0000') === true],
  ])('notices when AWS allows it: %s', async (name, hole) => {
    expect(await failures(run(hole))).toEqual([name])
  })

  it("doesn't count an unrelated error as a pass", async () => {
    const offline = { makeClient: () => ({ send: async () => Promise.reject(named('TimeoutError')) }) as never }
    expect(await failures(run(undefined, offline))).toHaveLength(6)
  })

  it('reports a failed read, and skips the untagged check when no server is given', async () => {
    const results = await run(undefined, { untaggedServer: undefined, readLog: async () => Promise.reject(new Error('offline')) })
    expect(results.filter((r) => r.result !== 'pass').map((r) => [r.name, r.result])).toEqual([
      ['Can read the log', 'FAIL'],
      ['Cannot read an untagged server', 'skipped'],
    ])
  })
})
