import { DescribeInstanceInformationCommand, ListCommandsCommand, SendCommandCommand, type SSMClient } from '@aws-sdk/client-ssm'
import type { ConnectionDetails } from '../modules/connections/connection-code.js'
import type { LogChunk } from './log-output.js'

type Client = Pick<SSMClient, 'send'>
export type CheckInput = {
  details: ConnectionDetails
  externalId: string
  taggedServer: string
  untaggedServer?: string
  /** Makes a client that uses the user's role with this external ID, or with none. */
  makeClient: (externalId: string | undefined) => Client
  readLog: () => Promise<LogChunk>
}
export type CheckResult = { name: string; result: 'pass' | 'FAIL' | 'skipped'; detail: string }

const DENIED = ['AccessDenied', 'AccessDeniedException']
const BAD_INPUT = ['InvalidParameters', 'ValidationException']

/** Tries what WhatBroke must be able to do, then everything AWS must refuse. Changes nothing on the server. */
export async function checkAws(input: CheckInput): Promise<CheckResult[]> {
  const { details, externalId, taggedServer, untaggedServer, makeClient } = input
  const results: CheckResult[] = []
  const client = makeClient(externalId)

  const mustBeRefused = async (name: string, expected: string[], action: () => Promise<unknown>) => {
    try {
      await action()
      results.push({ name, result: 'FAIL', detail: 'AWS ALLOWED THIS' })
    } catch (err) {
      const error = err instanceof Error ? err.name : String(err)
      // Any other error proves nothing, for example a typo or no network, so it doesn't count as a pass.
      results.push({ name, result: expected.includes(error) ? 'pass' : 'FAIL', detail: error })
    }
  }
  const readCommand = (server: string, inode = '0') =>
    new SendCommandCommand({
      DocumentName: details.documentName,
      InstanceIds: [server],
      Parameters: { Inode: [inode], Offset: ['0'] },
    })
  const list = () => new DescribeInstanceInformationCommand({ MaxResults: 5 })

  try {
    const { lines } = await input.readLog()
    results.push({ name: 'Can read the log', result: 'pass', detail: `${lines.length} lines` })
  } catch (err) {
    results.push({ name: 'Can read the log', result: 'FAIL', detail: err instanceof Error ? err.message : String(err) })
  }
  await mustBeRefused('Cannot run any other command', DENIED, () =>
    client.send(
      new SendCommandCommand({
        DocumentName: 'AWS-RunShellScript',
        InstanceIds: [taggedServer],
        Parameters: { commands: ['true'] },
      }),
    ),
  )
  await mustBeRefused('Cannot put shell code in the input', BAD_INPUT, () => client.send(readCommand(taggedServer, "0'; true #")))
  if (untaggedServer) {
    await mustBeRefused('Cannot read an untagged server', DENIED, () => client.send(readCommand(untaggedServer)))
  } else {
    results.push({ name: 'Cannot read an untagged server', result: 'skipped', detail: 'give an untagged server to check this' })
  }
  await mustBeRefused('Cannot list commands run by others', DENIED, () => client.send(new ListCommandsCommand({ MaxResults: 1 })))
  await mustBeRefused('Cannot use the role without the external ID', DENIED, () => makeClient(undefined).send(list()))
  await mustBeRefused('Cannot use the role with a wrong external ID', DENIED, () =>
    makeClient('00000000-0000-0000-0000-000000000000').send(list()),
  )
  return results
}
