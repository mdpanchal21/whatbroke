import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserError } from '../../src/shared/errors.js'
import type { Cursor, LogChunk } from '../../src/aws/log-output.js'
import { LogStreams, type Update } from '../../src/modules/servers/log-streams.js'
import { chunk } from '../helpers/app.js'

let time = 0
let streams: LogStreams
const read = vi.fn<(cursor: Cursor) => Promise<LogChunk>>()
beforeEach(() => {
  time = 0
  streams = new LogStreams(() => time)
  read.mockReset().mockResolvedValue(chunk([]))
})
const poll = (from?: Update) => streams.poll('server', read, from && { stream: from.stream, after: from.next })
const texts = (u: Update) => u.entries.map((e) => e.text)

describe('live log stream', () => {
  it('sends each line once, and continues from where the last read stopped', async () => {
    read.mockResolvedValueOnce(chunk(['a', 'b'], { cursor: { inode: '7', offset: '4' } }))
    const first = await poll()
    expect([first.reset, texts(first)]).toEqual([true, ['a', 'b']])
    time += 3000
    read.mockResolvedValueOnce(chunk(['c']))
    const second = await poll(first)
    expect([second.reset, texts(second)]).toEqual([false, ['c']])
    expect(read.mock.calls).toEqual([[{ inode: '0', offset: '0' }], [{ inode: '7', offset: '4' }]])
    expect(texts(await poll(second))).toEqual([])
  })

  it('reads once however many tabs ask, and a late tab still gets everything', async () => {
    read.mockResolvedValueOnce(chunk(['a']))
    const [one, two] = await Promise.all([poll(), poll(), poll()])
    expect(two).toEqual(one)
    time += 3000
    read.mockResolvedValueOnce(chunk(['b']))
    expect(texts(await poll(one))).toEqual(['b'])
    expect(texts(await poll(two))).toEqual(['b'])
    expect(texts(await poll())).toEqual(['a', 'b'])
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('loses nothing when a read fails', async () => {
    read.mockResolvedValueOnce(chunk(['a'], { cursor: { inode: '7', offset: '2' } }))
    const first = await poll()
    time += 3000
    read.mockRejectedValueOnce(new UserError(504, 'No answer'))
    await expect(poll(first)).rejects.toThrow('No answer')
    time += 3000
    read.mockResolvedValueOnce(chunk(['b']))
    expect(texts(await poll(first))).toEqual(['b'])
    expect(read.mock.lastCall).toEqual([{ inode: '7', offset: '2' }])
  })

  it('slows down when AWS says there are too many requests', async () => {
    read.mockRejectedValue(new UserError(429, 'Too many'))
    for (const [wait, reads] of [
      [0, 1],
      [9000, 1],
      [1000, 2],
      [19_000, 2],
      [1000, 3],
    ] as const) {
      time += wait
      await expect(poll()).rejects.toThrow('Too many')
      expect(read).toHaveBeenCalledTimes(reads)
    }
  })

  it('marks skipped lines and a replaced file where they happened', async () => {
    const first = await poll()
    time += 3000
    read.mockResolvedValueOnce(chunk(['new'], { rotated: true, skippedBytes: 5000 }))
    expect((await poll(first)).entries).toMatchObject([
      { text: 'The log file was replaced or emptied', notice: true },
      { text: expect.stringContaining('5 KB skipped'), notice: true },
      { text: 'new' },
    ])
  })

  it('keeps a limited number of lines and resets a tab that fell too far behind', async () => {
    const add = async (lines: string[], start: string) => {
      time += 3000
      read.mockResolvedValueOnce(chunk(lines, { cursor: { inode: '7', offset: '99' }, start }))
      return poll()
    }
    const first = await add(['old'], '10')
    expect(first.older).toEqual({ inode: '7', before: '10' })
    await add(Array(1500).fill('a'), '20')
    // Whole reads are dropped, so the lines before the first one left can still be found.
    const full = await add(Array(1500).fill('b'), '30')
    expect([full.entries.length, full.entries[0]!.text, full.older]).toEqual([1500, 'b', { inode: '7', before: '30' }])
    expect((await poll({ ...first, next: 1 })).reset).toBe(true)
    await add(['x'.repeat(900_000)], '40')
    expect(texts(await add(['y'.repeat(900_000)], '50'))).toEqual(['y'.repeat(900_000)])
  })

  it('says where older lines are, until the file is replaced', async () => {
    read.mockResolvedValueOnce(chunk(['a'], { start: '50' }))
    const first = await poll()
    expect(first.older).toEqual({ inode: '1', before: '50' })
    time += 3000
    read.mockResolvedValueOnce(chunk(['b'], { start: '52' }))
    const second = await poll(first)
    expect(second).not.toHaveProperty('older')
    time += 3000
    read.mockResolvedValueOnce(chunk(['c'], { start: '0', rotated: true }))
    expect(await poll(second)).toMatchObject({ reset: false, older: null })
    expect(await poll()).toMatchObject({ reset: true, older: null })
  })

  it('forgets the lines 10 minutes after the last viewer', async () => {
    read.mockResolvedValueOnce(chunk(['a']))
    const first = await poll()
    time += 9 * 60_000
    expect((await poll(first)).reset).toBe(false)
    time += 11 * 60_000
    const later = await poll(first)
    expect([later.reset, texts(later)]).toEqual([true, []])
    expect(read.mock.lastCall).toEqual([{ inode: '0', offset: '0' }])
  })
})
