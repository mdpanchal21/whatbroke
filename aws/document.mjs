import { readFileSync } from 'node:fs'

// Strict on purpose: the path is placed inside a shell script that runs as root.
// Hidden folders like /home/ubuntu/.pm2 are allowed; ".." is not.
// Also used as the CloudFormation AllowedPattern, so keep it valid for JS and Java.
export const LOG_PATH_PATTERN = '^(/[.]?[A-Za-z0-9_][A-Za-z0-9._-]*)+$'

export const scriptLines = readFileSync(new URL('read-log.sh', import.meta.url), 'utf8')
  .trimEnd()
  .split('\n')

const number = (description) => ({
  type: 'String',
  description,
  default: '0',
  allowedPattern: '^(0|[1-9][0-9]{0,17})$',
})

export const ssmDocument = (runCommand) => ({
  schemaVersion: '2.2',
  description: 'WhatBroke: read lines from one fixed log file',
  parameters: {
    Inode: number('Inode from the previous read, or 0 for the first read'),
    Offset: number('Next byte from the previous read'),
    Before: number('Read the lines before this byte, or 0 for new lines'),
  },
  mainSteps: [
    {
      action: 'aws:runShellScript',
      name: 'readLog',
      precondition: { StringEquals: ['platformType', 'Linux'] },
      inputs: { timeoutSeconds: '15', runCommand },
    },
  ],
})
