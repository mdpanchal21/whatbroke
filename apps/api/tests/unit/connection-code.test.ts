import { describe, expect, it } from 'vitest'
import { parseConnectionCode } from '../../src/modules/connections/connection-code.js'
import { CODE, ROLE_ARN } from '../helpers/app.js'

describe('connection code', () => {
  it('reads every part, ignoring spaces around it', () => {
    expect(parseConnectionCode(`\n ${CODE} `)).toEqual({
      region: 'ap-south-1',
      roleArn: ROLE_ARN,
      documentName: 'stack-ReadLog-XY',
      logPath: '/var/log/app.log',
    })
  })

  it.each([
    ['nothing', ''],
    ['an unknown version', CODE.replace('whatbroke1', 'whatbroke9')],
    ['a region that is a web address', CODE.replace('ap-south-1', 'evil.com')],
    ['a user instead of a role', CODE.replace(':role/', ':user/')],
    ['a document name with odd characters', CODE.replace('stack-ReadLog-XY', 'a b;c')],
    ['a path that is not complete', CODE.replace('/var/log/app.log', 'app.log')],
    ['a missing part', CODE.slice(0, CODE.lastIndexOf('|'))],
    ['an extra part', `${CODE}|more`],
  ])('refuses %s', (_, code) => {
    expect(() => parseConnectionCode(code)).toThrow('not valid')
  })
})
