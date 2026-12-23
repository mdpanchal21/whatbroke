import { UserError } from '../shared/errors.js'

/** Where the last read stopped. Kept as text because inode numbers can be too big for a JS number. */
export type Cursor = { inode: string; offset: string }
export type LogChunk = { lines: string[]; cursor: Cursor; skippedBytes: number; rotated: boolean }

export const FIRST_READ: Cursor = { inode: '0', offset: '0' }

const PROBLEMS: Record<string, string> = {
  not_found: 'The log file was not found on this server. Check that the app has started and that the path is right.',
  not_a_file: 'The log path is a folder or something else, not a file. Use the full path of the log file.',
  symlink: 'The log path goes through a symlink. For safety we only read the real file, so connect again using its real path.',
}

/* eslint-disable no-control-regex -- finding control characters is the point here */
// Terminal colour codes and other control characters. Tabs are kept.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g
/* eslint-enable no-control-regex */
const HEADER = /^WHATBROKE\/1 status=ok inode=(\d+) start=\d+ next=(\d+) skipped=(\d+) rotated=([01])$/

/** Reads the output of aws/read-log.sh: one header line, then the log lines. */
export function parseLogOutput(output: string): LogChunk {
  const newline = output.indexOf('\n')
  const header = (newline === -1 ? output : output.slice(0, newline)).trimEnd()
  const problem = header.match(/^WHATBROKE\/1 status=(\w+)$/)?.[1]
  if (problem) throw new UserError(422, PROBLEMS[problem] ?? 'The log file could not be read.')
  const [, inode, offset, skipped, rotated] = header.match(HEADER) ?? []
  if (!inode || !offset) throw new Error('Unexpected output from the read-log command')

  const body = newline === -1 ? '' : output.slice(newline + 1).replace(/\n$/, '')
  return {
    lines: body === '' ? [] : body.split('\n').map((line) => line.replace(ANSI, '').replace(CONTROL, '')),
    cursor: { inode, offset },
    skippedBytes: Number(skipped),
    rotated: rotated === '1',
  }
}
