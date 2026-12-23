import { describe, expect, it } from 'vitest'
import { parseLogOutput } from '../../src/aws/log-output.js'

describe('log output', () => {
  const lines = (body: string) => parseLogOutput(`WHATBROKE/1 status=ok inode=1 start=0 next=1 skipped=0 rotated=0${body}`).lines

  it('keeps blank lines, spaces and tabs, and handles an empty file', () => {
    expect(lines('\na\n\n  \tat b\n')).toEqual(['a', '', '  \tat b'])
    expect(lines('\n')).toEqual([])
    expect(lines('')).toEqual([])
  })

  it('removes colour codes and control characters but leaves HTML as plain text', () => {
    expect(lines('\n\x1b[31mERROR\x1b[0m bad\x00\x07\r\n<script>alert(1)</script>\n')).toEqual([
      'ERROR bad',
      '<script>alert(1)</script>',
    ])
  })

  it('refuses output that is not from our command', () => {
    expect(() => parseLogOutput('something else')).toThrow('Unexpected output')
  })
})
