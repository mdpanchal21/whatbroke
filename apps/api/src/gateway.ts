import { stat } from 'node:fs/promises'
import { DescribeInstanceInformationCommand, SSMClient, type DescribeInstanceInformationResult } from '@aws-sdk/client-ssm'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { UserError } from './errors.js'

export type FoundServer = { instanceId: string; name: string; online: boolean; lastSeenAt: Date | null }
export type Target = { region: string; roleArn: string; externalId: string }

/** How the app reaches servers. The demo version lets everything run without AWS. */
export interface Gateway {
  listServers(target: Target): Promise<FoundServer[]>
}

type Client = { send(command: DescribeInstanceInformationCommand): Promise<DescribeInstanceInformationResult> }

const createClient = ({ region, roleArn, externalId }: Target): Client =>
  new SSMClient({
    region,
    maxAttempts: 3,
    credentials: fromTemporaryCredentials({
      params: { RoleArn: roleArn, ExternalId: externalId, RoleSessionName: 'whatbroke', DurationSeconds: 900 },
      clientConfig: { region },
    }),
  })

function explain(err: unknown): Error {
  const name = err instanceof Error ? err.name : ''
  if (name === 'CredentialsProviderError') return new UserError(503, 'WhatBroke has no AWS credentials set up yet.')
  if (name === 'AccessDenied' || name === 'AccessDeniedException') {
    return new UserError(400, 'AWS refused access. Check that the stack finished and that you did not change the values we gave you.')
  }
  return err instanceof Error ? err : new Error(String(err))
}

export const awsGateway = (makeClient = createClient): Gateway => ({
  async listServers(target) {
    const client = makeClient(target)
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
      throw explain(err)
    }
    return servers
  },
})

/** One pretend server: the demo app. It counts as online while its log is still growing. */
export const demoGateway = (logFile: string): Gateway => ({
  async listServers() {
    const lastSeenAt = await stat(logFile).then((s) => s.mtime, () => null)
    const online = lastSeenAt !== null && Date.now() - lastSeenAt.getTime() < 15_000
    return [{ instanceId: 'i-00000000000000000', name: 'demo-server', online, lastSeenAt }]
  },
})
