import { appendFile, mkdtemp, realpath, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DescribeInstanceInformationResult } from '@aws-sdk/client-ssm'
import { describe, expect, it, vi } from 'vitest'
import type { SSMClient } from '@aws-sdk/client-ssm'
import { awsGateway, demoGateway } from '../../src/aws/gateway.js'
import { FIRST_READ, olderThan, type Before, type Cursor } from '../../src/aws/log-output.js'

const target = { region: 'ap-south-1', roleArn: 'arn:aws:iam::123456789012:role/x', externalId: 'e' }
const client = (send: unknown) => () => ({ send }) as Pick<SSMClient, 'send'>
const named = (name: string) => Object.assign(new Error('raw aws text'), { name })

describe('AWS gateway', () => {
  it('asks only for tagged servers, reads every page, and skips non-EC2 machines', async () => {
    const pages: DescribeInstanceInformationResult[] = [
      {
        InstanceInformationList: [{ InstanceId: 'i-0123456789abcdef0', ComputerName: 'web', PingStatus: 'Online' }],
        NextToken: 'more',
      },
      {
        InstanceInformationList: [
          { InstanceId: 'mi-0123456789abcdef0' },
          { InstanceId: 'i-0123456789abcdef1', PingStatus: 'ConnectionLost' },
        ],
      },
    ]
    const send = vi.fn(async (_command: { input: object }) => pages[send.mock.calls.length - 1]!)
    const servers = await awsGateway(client(send)).listServers(target)
    expect(servers.map((s) => [s.instanceId, s.online])).toEqual([
      ['i-0123456789abcdef0', true],
      ['i-0123456789abcdef1', false],
    ])
    expect(send.mock.calls.map(([c]) => c.input)).toMatchObject([
      { Filters: [{ Key: 'tag:WhatBroke', Values: ['true'] }], NextToken: undefined },
      { Filters: [{ Key: 'tag:WhatBroke', Values: ['true'] }], NextToken: 'more' },
    ])
  })

  it('explains the errors users can fix', async () => {
    const failing = (name: string) => awsGateway(client(async () => Promise.reject(named(name)))).listServers(target)
    await expect(failing('AccessDenied')).rejects.toMatchObject({ status: 400 })
    await expect(failing('CredentialsProviderError')).rejects.toMatchObject({ status: 503 })
    await expect(failing('SomethingElse')).rejects.not.toHaveProperty('status')
  })
})

describe('reading a log through AWS', () => {
  const logTarget = { ...target, instanceId: 'i-0123456789abcdef0', documentName: 'stack-ReadLog-XY' }
  /** Fakes AWS: accepts the command, then gives each of these replies in turn, repeating the last. */
  const read = (...replies: (object | Error)[]) => {
    const send = vi.fn(async (command: { constructor: { name: string }; input: object }) => {
      if (command.constructor.name === 'SendCommandCommand') return { Command: { CommandId: 'c-1' } }
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!
      if (reply instanceof Error) throw reply
      return reply
    })
    return { send, result: awsGateway(client(send), { pollMs: 1, waitMs: 500 }).readLog(logTarget, FIRST_READ) }
  }
  const success = (StandardOutputContent: string) => ({ Status: 'Success', StandardOutputContent })
  const refused = (name: string) =>
    awsGateway(
      client(async () => Promise.reject(named(name))),
      { pollMs: 1, waitMs: 50 },
    ).readLog(logTarget, FIRST_READ)

  it('runs only our command on one server, and waits until AWS has the result', async () => {
    const { send, result } = read(
      named('InvocationDoesNotExist'),
      { Status: 'Pending' },
      { Status: 'InProgress' },
      success('WHATBROKE/1 status=ok inode=5 start=0 next=8 skipped=0 rotated=0\none\ntwo\n'),
    )
    expect(await result).toEqual({
      lines: ['one', 'two'],
      cursor: { inode: '5', offset: '8' },
      start: '0',
      skippedBytes: 0,
      rotated: false,
    })
    expect(send.mock.calls[0]![0].input).toEqual({
      DocumentName: 'stack-ReadLog-XY',
      InstanceIds: ['i-0123456789abcdef0'],
      Parameters: { Inode: ['0'], Offset: ['0'] },
      TimeoutSeconds: 30,
    })
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('sends the position of older lines only when it asks for them, because old commands refuse it', async () => {
    const send = vi.fn(async (_command: { input: object }) => ({
      Command: { CommandId: 'c-1' },
      ...success('WHATBROKE/1 status=ok inode=5 start=40 next=90 skipped=0 rotated=0\nold\n'),
    }))
    const gateway = awsGateway(client(send), { pollMs: 1, waitMs: 500 })
    expect(await gateway.readLog(logTarget, { inode: '5', before: '90' })).toMatchObject({ lines: ['old'], start: '40' })
    expect(send.mock.calls[0]![0].input).toMatchObject({ Parameters: { Inode: ['5'], Before: ['90'] } })
  })

  it('reuses its AWS login, but asks for a new one after being refused', async () => {
    let refuse = false
    const makeClient = vi.fn(
      client(async () => {
        if (refuse) throw named('ExpiredTokenException')
        return { InstanceInformationList: [] }
      }),
    )
    const gateway = awsGateway(makeClient)
    await gateway.listServers(target)
    await gateway.listServers(target)
    expect(makeClient).toHaveBeenCalledTimes(1)
    await gateway.listServers({ ...target, externalId: 'other' })
    expect(makeClient).toHaveBeenCalledTimes(2)
    refuse = true
    await expect(gateway.listServers(target)).rejects.toMatchObject({ status: 400 })
    refuse = false
    await gateway.listServers(target)
    expect(makeClient).toHaveBeenCalledTimes(3)
  })

  it('stops waiting when the server never answers', async () => {
    await expect(read({ Status: 'Pending' }).result).rejects.toMatchObject({ status: 504 })
  })

  it('has a clear message for each problem', async () => {
    await expect(read(success('WHATBROKE/1 status=not_found\n')).result).rejects.toThrow(/not found/)
    await expect(read(success('WHATBROKE/1 status=not_a_file\n')).result).rejects.toThrow(/folder/)
    await expect(read(success('WHATBROKE/1 status=symlink\n')).result).rejects.toThrow(/symlink/)
    await expect(read(success('WHATBROKE/1 status=replaced\n')).result).rejects.toThrow(/replaced or emptied/)
    await expect(refused('InvalidParameters')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/too old/) })
    await expect(refused('InvalidInstanceId')).rejects.toThrow(/offline/)
    await expect(refused('AccessDeniedException')).rejects.toThrow(/tag/)
    await expect(refused('InvalidDocument')).rejects.toThrow(/connect again/)
    await expect(refused('ThrottlingException')).rejects.toMatchObject({ status: 429 })
  })

  it('never writes log lines to our own logs when a command fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(read({ Status: 'Failed', StandardOutputContent: 'private line' }).result).rejects.toMatchObject({ status: 502 })
    expect(JSON.stringify(log.mock.calls)).not.toContain('private line')
    log.mockRestore()
  })
})

describe('demo gateway', () => {
  it('is online only while the log is fresh', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lv-'))
    const file = join(dir, 'app.log')
    const online = async () => (await demoGateway(file).listServers(target))[0]!.online
    expect(await online()).toBe(false)
    await writeFile(file, 'x\n')
    expect(await online()).toBe(true)
    await utimes(file, new Date(0), new Date(0))
    expect(await online()).toBe(false)
    await rm(dir, { recursive: true })
  })

  it('reads the log with the real script, even from an awkward path', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "lv it's $(id) ")))
    const file = join(dir, 'app.log')
    const read = (cursor = FIRST_READ) => demoGateway(file).readLog({ ...target, instanceId: '', documentName: '' }, cursor)
    await expect(read()).rejects.toThrow(/not found/)
    await writeFile(file, Array.from({ length: 250 }, (_, i) => `line ${i + 1}\n`).join(''))
    const { lines, cursor } = await read()
    expect([lines.length, lines[0], lines.at(-1)]).toEqual([200, 'line 51', 'line 250'])
    await appendFile(file, 'fresh\n')
    expect((await read(cursor)).lines).toEqual(['fresh'])
    await writeFile(file, 'emptied\n')
    expect(await read(cursor)).toMatchObject({ lines: ['emptied'], rotated: true })
    await utimes(file, new Date(0), new Date(0))
    await expect(read()).rejects.toThrow(/not running/)
    await rm(dir, { recursive: true })
  })

  it('goes back through the log page by page, with no gap and no repeat', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'lv-')))
    const file = join(dir, 'app.log')
    const all = Array.from({ length: 450 }, (_, i) => `line ${i + 1}`)
    await writeFile(file, all.join('\n') + '\n')
    const read = (from: Cursor | Before) => demoGateway(file).readLog({ ...target, instanceId: '', documentName: '' }, from)

    let page = await read(FIRST_READ)
    const first = olderThan(page)!
    const pages = [page.lines]
    for (let from = olderThan(page); from; from = olderThan(page)) {
      await appendFile(file, 'written meanwhile\n')
      page = await read(from)
      pages.unshift(page.lines)
    }
    expect(pages.map((p) => p.length)).toEqual([50, 200, 200])
    expect(pages.flat()).toEqual(all)

    await writeFile(file, 'emptied\n')
    await expect(read(first)).rejects.toThrow(/replaced or emptied/)
    await rm(dir, { recursive: true })
  })
})
