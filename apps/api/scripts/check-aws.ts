// Proves on a real AWS account that WhatBroke can read the log and nothing more. See docs/AWS-TEST.md.
import { SSMClient } from '@aws-sdk/client-ssm'
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers'
import { checkAws } from '../src/aws/aws-check.js'
import { parseConnectionCode } from '../src/modules/connections/connection-code.js'
import { awsGateway } from '../src/aws/gateway.js'
import { FIRST_READ } from '../src/aws/log-output.js'

const [code, externalId, taggedServer, untaggedServer] = process.argv.slice(2)
if (!code || !externalId || !taggedServer) {
  console.error("Usage: npm run check:aws -w apps/api -- 'CONNECTION_CODE' EXTERNAL_ID TAGGED_SERVER [UNTAGGED_SERVER]")
  process.exit(2)
}

const details = parseConnectionCode(code)
const { region, roleArn, documentName } = details
const results = await checkAws({
  details,
  externalId,
  taggedServer,
  untaggedServer,
  makeClient: (ExternalId) =>
    new SSMClient({
      region,
      credentials: fromTemporaryCredentials({
        params: { RoleArn: roleArn, ExternalId, RoleSessionName: 'whatbroke-check', DurationSeconds: 900 },
        clientConfig: { region },
      }),
    }),
  readLog: () => awsGateway().readLog({ region, roleArn, externalId, instanceId: taggedServer, documentName }, FIRST_READ),
})

for (const { name, result, detail } of results) console.log(`${result.padEnd(8)}${name} (${detail})`)
const failed = results.filter((r) => r.result === 'FAIL').length
console.log(failed ? `\n${failed} of ${results.length} checks FAILED` : '\nNo check failed')
process.exitCode = failed ? 1 : 0
