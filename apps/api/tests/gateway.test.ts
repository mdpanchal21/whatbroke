import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DescribeInstanceInformationResult } from '@aws-sdk/client-ssm'
import { describe, expect, it, vi } from 'vitest'
import { awsGateway, demoGateway } from '../src/gateway.js'

const target = { region: 'ap-south-1', roleArn: 'arn:aws:iam::123456789012:role/x', externalId: 'e' }
const named = (name: string) => Object.assign(new Error('raw aws text'), { name })

describe('AWS gateway', () => {
  it('asks only for tagged servers, reads every page, and skips non-EC2 machines', async () => {
    const pages: DescribeInstanceInformationResult[] = [
      { InstanceInformationList: [{ InstanceId: 'i-0123456789abcdef0', ComputerName: 'web', PingStatus: 'Online' }], NextToken: 'more' },
      { InstanceInformationList: [{ InstanceId: 'mi-0123456789abcdef0' }, { InstanceId: 'i-0123456789abcdef1', PingStatus: 'ConnectionLost' }] },
    ]
    const send = vi.fn(async (_command: { input: object }) => pages[send.mock.calls.length - 1]!)
    const servers = await awsGateway(() => ({ send })).listServers(target)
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
    const failing = (name: string) => awsGateway(() => ({ send: async () => Promise.reject(named(name)) })).listServers(target)
    await expect(failing('AccessDenied')).rejects.toMatchObject({ status: 400 })
    await expect(failing('CredentialsProviderError')).rejects.toMatchObject({ status: 503 })
    await expect(failing('SomethingElse')).rejects.not.toHaveProperty('status')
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
})
