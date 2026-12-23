import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const WEB = join(import.meta.dirname, '../..')
const css = readFileSync(join(WEB, 'app/globals.css'), 'utf8')
const guide = readFileSync(join(WEB, '../../docs/THEME.md'), 'utf8')

/** Name -> [light, dark] */
const colors = Object.fromEntries(
  [...css.matchAll(/^ {2}(--[\w-]+): (?:light-dark\((#\w{6}), (#\w{6})\)|(#\w{6}));$/gm)].map(([, name, light, dark, both]) => [
    name!,
    [light ?? both!, dark ?? both!],
  ]),
)

const brightness = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

describe('theme', () => {
  it('matches the table in docs/THEME.md', () => {
    const table = [...guide.matchAll(/^\| `(--[\w-]+)` \| `(#\w{6})` \| `(#\w{6})` \|/gm)].map(([, name, ...both]) => [
      name,
      both,
    ])
    expect(Object.fromEntries(table)).toEqual(colors)
  })

  // 4.5 is the WCAG AA limit for normal text.
  it.each([
    ...['--text', '--muted', '--link', '--bad'].flatMap((text) => [
      [text, '--bg'],
      [text, '--panel'],
    ]),
    ['--good', '--panel'],
    ['--good', '--bg'],
    ['--warn', '--panel'],
    ['--warn', '--bg'],
    ['--on-accent', '--accent'],
    ['--on-accent', '--accent-hover'],
    ['--bar-text', '--bar'],
    ['--bar-muted', '--bar'],
    ['--log-text', '--log'],
    ['--log-text', '--log-match'],
    ['--log-notice', '--log'],
    ['--log-bad', '--log-bad-row'],
  ])('%s is easy to read on %s', (text, background) => {
    for (const mode of [0, 1]) expect(contrast(colors[text!]![mode]!, colors[background!]![mode]!)).toBeGreaterThanOrEqual(4.5)
  })

  it('is the only place with colour codes', () => {
    for (const dir of ['app', 'components', 'lib']) {
      const files = readdirSync(join(WEB, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f))
      for (const file of files) expect(readFileSync(join(WEB, dir, file), 'utf8'), file).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    }
    expect(css.slice(css.indexOf('* {'))).not.toMatch(/#[0-9a-f]{3,8}\b/i)
  })
})
