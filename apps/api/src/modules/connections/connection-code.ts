import { UserError } from '../../shared/errors.js'

export type ConnectionDetails = { region: string; roleArn: string; documentName: string; logPath: string }

// The region becomes part of the AWS address we call, so it must look like a real region.
export const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/

/** Whether both codes belong to the same AWS account and region, so they lead to the same servers. */
export const samePlace = (a: Pick<ConnectionDetails, 'region' | 'roleArn'>, b: Pick<ConnectionDetails, 'region' | 'roleArn'>) =>
  a.region === b.region && a.roleArn.split(':')[4] === b.roleArn.split(':')[4]

/** Reads the ConnectionCode output of aws/connect-template.json. */
export function parseConnectionCode(input: string): ConnectionDetails {
  const [version, region = '', roleArn = '', documentName = '', logPath = '', ...rest] = input.trim().split('|')
  const valid =
    version === 'whatbroke1' &&
    REGION.test(region) &&
    /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/.test(roleArn) &&
    /^[\w.-]{3,128}$/.test(documentName) &&
    /^\/[\w./-]{1,499}$/.test(logPath) &&
    rest.length === 0
  if (!valid) {
    throw new UserError(
      400,
      "That connection code is not valid. Copy the whole ConnectionCode value from the stack's Outputs tab.",
    )
  }
  return { region, roleArn, documentName, logPath }
}
