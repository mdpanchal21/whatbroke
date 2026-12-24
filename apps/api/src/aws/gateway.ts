import { execFile } from 'node:child_process'
import { readFile, realpath, stat } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import {
  DescribeInstanceInformationCommand,
  GetCommandInvocationCommand,
  SendCommandCommand,
  SSMClient,
  type GetCommandInvocationResult,
} from '@aws-sdk/client-ssm'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { UserError } from '../shared/errors.js'
import { parseLogOutput, type Before, type Cursor, type LogChunk } from './log-output.js'

export type FoundServer = { instanceId: string; name: string; online: boolean; lastSeenAt: Date | null }
export type Target = { region: string; roleArn: string; externalId: string }
export type LogTarget = Target & { instanceId: string; documentName: string }

/** How the app reaches servers. The demo version lets everything run without AWS. */
export interface Gateway {
  listServers(target: Target): Promise<FoundServer[]>
  /**
   * The lines after a cursor, or the last lines on the first read, or the lines before a byte.
   * Throws a UserError when the user can fix the problem.
   */
  readLog(target: LogTarget, from: Cursor | Before): Promise<LogChunk>
}

type Client = Pick<SSMClient, 'send'>

const createClient = ({ region, roleArn, externalId }: Target): Client =>
  new SSMClient({
    region,
    maxAttempts: 3,
    credentials: fromTemporaryCredentials({
      params: { RoleArn: roleArn, ExternalId: externalId, RoleSessionName: 'whatbroke', DurationSeconds: 900 },
      clientConfig: { region },
    }),
  })

// The last three can happen when the role is deleted while we still hold its temporary credentials.
const DENIED = new Set([
  'AccessDenied',
  'AccessDeniedException',
  'UnrecognizedClientException',
  'InvalidClientTokenId',
  'ExpiredTokenException',
])
const MAX_CLIENTS = 500

const errorName = (err: unknown) => (err instanceof Error ? err.name : '')
const OFFLINE = 'This server is offline or not reachable through AWS Systems Manager. Check that it is running, then try again.'

function explain(err: unknown, accessDenied: string): Error {
  const name = errorName(err)
  if (name === 'CredentialsProviderError') return new UserError(503, 'WhatBroke has no AWS credentials set up yet.')
  if (DENIED.has(name)) return new UserError(400, accessDenied)
  if (name === 'InvalidInstanceId') return new UserError(409, OFFLINE)
  if (name === 'InvalidDocument') {
    return new UserError(409, 'The read-log command no longer exists in AWS. If you changed or deleted the stack, connect again.')
  }
  if (name === 'InvalidParameters') {
    // Our inputs are checked before, so the command in the user's account doesn't know one of them yet.
    return new UserError(
      409,
      "The read command in your AWS account is too old for this. The connection's Settings show how to get the newest one.",
    )
  }
  if (name === 'ThrottlingException' || name === 'TooManyUpdates') {
    return new UserError(429, 'AWS is getting too many requests right now. Wait a moment, then try again.')
  }
  return err instanceof Error ? err : new Error(String(err))
}

const RUNNING = new Set(['Pending', 'InProgress', 'Delayed', 'Cancelling'])

export const awsGateway = (makeClient = createClient, { pollMs = 500, waitMs = 15_000 } = {}): Gateway => {
  // Reused, so live updates don't ask AWS for new temporary credentials every few seconds.
  const clients = new Map<string, Client>()
  const keyOf = (t: Target) => [t.region, t.roleArn, t.externalId].join('|')
  const clientFor = (target: Target) => {
    const key = keyOf(target)
    const client = clients.get(key) ?? makeClient(target)
    clients.delete(key)
    clients.set(key, client) // most recently used goes last
    if (clients.size > MAX_CLIENTS) clients.delete(clients.keys().next().value!)
    return client
  }
  const forgetIfDenied = (target: Target, err: unknown) => {
    if (DENIED.has(errorName(err))) clients.delete(keyOf(target))
  }

  /** Waits for a command to finish. Returns null if it takes too long. */
  async function waitForResult(client: Client, CommandId: string, InstanceId: string) {
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline) {
      await sleep(pollMs)
      try {
        const result: GetCommandInvocationResult = await client.send(new GetCommandInvocationCommand({ CommandId, InstanceId }))
        if (!RUNNING.has(result.Status ?? '')) return result
      } catch (err) {
        // AWS needs a moment before it knows about a new command.
        if (errorName(err) !== 'InvocationDoesNotExist') throw err
      }
    }
    return null
  }

  return {
    async listServers(target) {
      const client = clientFor(target)
      const servers: FoundServer[] = []
      let NextToken: string | undefined
      try {
        do {
          const page = await client.send(
            new DescribeInstanceInformationCommand({
              Filters: [{ Key: 'tag:WhatBroke', Values: ['true'] }],
              MaxResults: 50,
              NextToken,
            }),
          )
          for (const s of page.InstanceInformationList ?? []) {
            // Skip non-EC2 machines (mi-...), which the role can't use.
            if (!s.InstanceId?.startsWith('i-')) continue
            servers.push({
              instanceId: s.InstanceId,
              name: s.ComputerName ?? '',
              online: s.PingStatus === 'Online',
              lastSeenAt: s.LastPingDateTime ?? null,
            })
          }
          NextToken = page.NextToken || undefined
        } while (NextToken)
      } catch (err) {
        forgetIfDenied(target, err)
        throw explain(
          err,
          'AWS refused access. Check that the stack finished and that you did not change the values we gave you.',
        )
      }
      return servers
    },

    async readLog({ instanceId, documentName, ...target }, from) {
      const client = clientFor(target)
      let result: GetCommandInvocationResult | null
      try {
        const { Command } = await client.send(
          new SendCommandCommand({
            DocumentName: documentName,
            InstanceIds: [instanceId],
            // Commands from before older lines existed don't know `Before`, so it is only sent when needed.
            Parameters: { Inode: [from.inode], ...('before' in from ? { Before: [from.before] } : { Offset: [from.offset] }) },
            TimeoutSeconds: 30, // the shortest AWS allows
          }),
        )
        if (!Command?.CommandId) throw new Error('AWS returned no command ID')
        result = await waitForResult(client, Command.CommandId, instanceId)
      } catch (err) {
        forgetIfDenied(target, err)
        throw explain(
          err,
          'AWS refused to read this log. The server may have lost its WhatBroke tag, or the stack may have been deleted.',
        )
      }
      if (!result)
        throw new UserError(504, 'The server did not answer in time. It may be offline or busy. Try again in a moment.')
      if (result.Status !== 'Success') {
        // Status only: the output could contain the user's log lines.
        console.error(`read-log command ended with status ${result.Status} (${result.StatusDetails})`)
        throw new UserError(502, 'The server could not run the read-log command. Try again in a moment.')
      }
      return parseLogOutput(result.StandardOutputContent ?? '')
    },
  }
}

const SCRIPT = new URL('../../../../aws/read-log.sh', import.meta.url)

/** One pretend server: the demo app. It counts as online while its log is still growing. */
export const demoGateway = (logFile: string): Gateway => {
  const lastWrite = () =>
    stat(logFile).then(
      (s) => s.mtime,
      () => null,
    )
  const isFresh = (time: Date) => Date.now() - time.getTime() < 15_000
  return {
    async listServers() {
      const lastSeenAt = await lastWrite()
      return [
        {
          instanceId: 'i-00000000000000000',
          name: 'demo-server',
          online: lastSeenAt !== null && isFresh(lastSeenAt),
          lastSeenAt,
        },
      ]
    },
    // Runs the same script that AWS runs on a real server.
    async readLog(_target, from) {
      const written = await lastWrite()
      if (written && !isFresh(written)) throw new UserError(409, 'The demo app is not running. Start it, then try again.')
      const path = await realpath(logFile).catch(() => logFile)
      const script = (await readFile(SCRIPT, 'utf8'))
        .replace('__LOG_PATH__', () => path.replaceAll("'", "'\\''"))
        .replace('{{ Inode }}', from.inode)
        .replace('{{ Offset }}', 'before' in from ? '0' : from.offset)
        .replace('{{ Before }}', 'before' in from ? from.before : '0')
      const { stdout } = await promisify(execFile)('sh', ['-c', script], { timeout: 5000 })
      return parseLogOutput(stdout)
    },
  }
}
