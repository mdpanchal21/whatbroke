// Writes connect-template.json, the CloudFormation template users run in their AWS account.
// Run it after changing read-log.sh. Tests fail if the saved file is out of date.
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { LOG_PATH_PATTERN, scriptLines, ssmDocument } from './document.mjs'

const sub = (value) => ({ 'Fn::Sub': value })

export const template = {
  AWSTemplateFormatVersion: '2010-09-09',
  Description:
    'WhatBroke: allows reading ONE log file on servers tagged WhatBroke=true. It cannot run any other command. Delete this stack to remove access.',
  Parameters: {
    LogPath: {
      Type: 'String',
      Description: 'Full path of the log file, for example /var/log/myapp/app.log. Use the real file, not a symlink.',
      AllowedPattern: LOG_PATH_PATTERN,
      MaxLength: 500,
      ConstraintDescription: 'must be a full path using only letters, numbers, dots, dashes and underscores',
    },
    ExternalId: {
      Type: 'String',
      Description: 'Given by WhatBroke. Do not change it.',
      AllowedPattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',
    },
    WhatBrokePrincipalArn: {
      Type: 'String',
      Description: 'The IAM role or user WhatBroke runs as. Given by WhatBroke. Do not change it.',
      AllowedPattern: '^arn:aws[a-z-]*:iam::[0-9]{12}:(role|user)/[A-Za-z0-9+=,.@_/-]+$',
    },
  },
  Resources: {
    // No Name: a changed log path must replace the document. With a fixed name, old
    // versions (and old paths) could stay and still be run by asking for that version.
    ReadLogDocument: {
      Type: 'AWS::SSM::Document',
      Properties: {
        DocumentType: 'Command',
        DocumentFormat: 'JSON',
        TargetType: '/AWS::EC2::Instance',
        UpdateMethod: 'Replace',
        Content: ssmDocument(
          scriptLines.map((line) => (line.includes('__LOG_PATH__') ? sub(line.replace('__LOG_PATH__', '${LogPath}')) : line)),
        ),
      },
    },
    WhatBrokeRole: {
      Type: 'AWS::IAM::Role',
      Properties: {
        Description: 'Lets WhatBroke read one log file on servers tagged WhatBroke=true',
        MaxSessionDuration: 3600,
        AssumeRolePolicyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Effect: 'Allow',
              Principal: { AWS: { Ref: 'WhatBrokePrincipalArn' } },
              Action: 'sts:AssumeRole',
              Condition: { StringEquals: { 'sts:ExternalId': { Ref: 'ExternalId' } } },
            },
          ],
        },
        Policies: [
          {
            PolicyName: 'ReadOneLogFile',
            PolicyDocument: {
              Version: '2012-10-17',
              // SendCommand needs both the document AND the server to be allowed.
              Statement: [
                {
                  Sid: 'OnlyTheReadLogCommand',
                  Effect: 'Allow',
                  Action: 'ssm:SendCommand',
                  Resource: sub('arn:${AWS::Partition}:ssm:${AWS::Region}:${AWS::AccountId}:document/${ReadLogDocument}'),
                },
                {
                  Sid: 'OnlyOnTaggedServers',
                  Effect: 'Allow',
                  Action: 'ssm:SendCommand',
                  Resource: sub('arn:${AWS::Partition}:ec2:${AWS::Region}:${AWS::AccountId}:instance/*'),
                  Condition: { StringEquals: { 'ssm:resourceTag/WhatBroke': 'true' } },
                },
                {
                  // AWS lists no resource types for these two, so they need "*".
                  Sid: 'ReadCommandResultAndServerStatus',
                  Effect: 'Allow',
                  Action: ['ssm:GetCommandInvocation', 'ssm:DescribeInstanceInformation'],
                  Resource: '*',
                  Condition: { StringEquals: { 'aws:RequestedRegion': { Ref: 'AWS::Region' } } },
                },
              ],
            },
          },
        ],
      },
    },
  },
  Outputs: {
    ConnectionCode: {
      Description: 'Copy this into WhatBroke. It contains no secret.',
      Value: sub('whatbroke1|${AWS::Region}|${WhatBrokeRole.Arn}|${ReadLogDocument}|${LogPath}'),
    },
  },
}

export const render = () => JSON.stringify(template, null, 2) + '\n'
export const OUTPUT = new URL('connect-template.json', import.meta.url)

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(OUTPUT, render())
