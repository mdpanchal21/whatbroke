import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { OUTPUT, render, template } from './build-template.mjs'

const { Parameters, Resources } = template
const matches = (parameter, value) => new RegExp(Parameters[parameter].AllowedPattern).test(value)
const statements = Resources.WhatBrokeRole.Properties.Policies.flatMap((p) => p.PolicyDocument.Statement)
const content = Resources.ReadLogDocument.Properties.Content

test('the saved template is up to date', () => {
  assert.equal(readFileSync(OUTPUT, 'utf8'), render(), 'run: node aws/build-template.mjs')
})

test('the role has exactly these permissions', () => {
  const actions = statements.flatMap((s) => s.Action).sort()
  assert.deepEqual(actions, ['ssm:DescribeInstanceInformation', 'ssm:GetCommandInvocation', 'ssm:SendCommand', 'ssm:SendCommand'])
  assert.equal(Resources.WhatBrokeRole.Properties.ManagedPolicyArns, undefined)
})

test('SendCommand is limited to our document and tagged servers', () => {
  const [doc, server, ...rest] = statements.filter((s) => s.Action === 'ssm:SendCommand')
  assert.equal(rest.length, 0)
  assert.match(doc.Resource['Fn::Sub'], /:document\/\$\{ReadLogDocument\}$/)
  assert.match(server.Resource['Fn::Sub'], /:instance\/\*$/)
  assert.deepEqual(server.Condition, { StringEquals: { 'ssm:resourceTag/WhatBroke': 'true' } })
})

test('only WhatBroke, with the external ID, can use the role', () => {
  const trust = Resources.WhatBrokeRole.Properties.AssumeRolePolicyDocument.Statement
  assert.equal(trust.length, 1)
  assert.deepEqual(trust[0].Principal, { AWS: { Ref: 'WhatBrokePrincipalArn' } })
  assert.deepEqual(trust[0].Condition, { StringEquals: { 'sts:ExternalId': { Ref: 'ExternalId' } } })
})

test('the log path is set once, by CloudFormation, and callers cannot change it', () => {
  const lines = content.mainSteps[0].inputs.runCommand
  const dynamic = lines.filter((l) => typeof l !== 'string')
  assert.deepEqual(dynamic, [{ 'Fn::Sub': "LOG_PATH='${LogPath}'" }])
  assert.deepEqual(Object.keys(content.parameters), ['Inode', 'Offset', 'Before'])
  const placeholders = lines
    .filter((l) => typeof l === 'string')
    .join('\n')
    .match(/\{\{.*?\}\}/g)
  assert.deepEqual(placeholders, ['{{ Inode }}', '{{ Offset }}', '{{ Before }}'])
})

test('inputs refuse shell injection', () => {
  const bad = ["0'; id #", '$(id)', '-1', '01', '', '0\nid', '0\n', '{{x}}']
  for (const { allowedPattern } of Object.values(content.parameters)) {
    for (const value of bad) assert.ok(!new RegExp(allowedPattern).test(value), JSON.stringify(value))
    for (const value of ['0', '7540176', '935']) assert.ok(new RegExp(allowedPattern).test(value))
  }
})

test('log path pattern', () => {
  for (const p of ['/var/log/app.log', '/home/ubuntu/.pm2/logs/api-out.log']) assert.ok(matches('LogPath', p), p)
  for (const p of [
    'app.log',
    '/var/../etc/shadow',
    '/var/./a',
    '/..',
    '/...',
    '/..a',
    "/a'; id #",
    '/a b',
    '/a//b',
    '/a/',
    '/$(id)',
    '/{{x}}',
    '/a\n',
  ]) {
    assert.ok(!matches('LogPath', p), JSON.stringify(p))
  }
})

test('the app must be one named role or user, never everyone', () => {
  assert.ok(matches('WhatBrokePrincipalArn', 'arn:aws:iam::123456789012:role/whatbroke'))
  for (const p of ['*', 'arn:aws:iam::123456789012:root', 'arn:aws:iam::123456789012:role/*']) {
    assert.ok(!matches('WhatBrokePrincipalArn', p), p)
  }
})

test('CloudFormation produces the same command as the hand-made document', () => {
  const path = '/home/ubuntu/.pm2/logs/api-out.log'
  const resolved = JSON.parse(JSON.stringify(content), (_, v) => v?.['Fn::Sub']?.replace('${LogPath}', path) ?? v)
  const script = new URL('build-document.mjs', import.meta.url).pathname
  assert.deepEqual(resolved, JSON.parse(execFileSync('node', [script, path], { encoding: 'utf8' })))
})
