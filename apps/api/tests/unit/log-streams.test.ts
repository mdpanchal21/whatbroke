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
    read.mockResolvedValueOnce(chunk(['old']))
    const first = await poll()
    time += 3000
    read.mockResolvedValueOnce(chunk(Array.from({ length: 2500 }, (_, i) => `${i}`)))
    const update = await poll({ ...first, next: 0 })
    expect([update.reset, update.entries.length, update.entries.at(-1)!.text]).toEqual([true, 2000, '2499'])
    time += 3000
    read.mockResolvedValueOnce(chunk(['x'.repeat(900_000), 'y'.repeat(900_000)]))
    expect((await poll()).entries).toHaveLength(1)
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
