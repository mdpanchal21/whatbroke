import { randomUUID } from 'node:crypto'
import { UserError } from '../../shared/errors.js'
import { FIRST_READ, type Cursor, type LogChunk } from '../../aws/log-output.js'

/** `notice` marks a message from us, such as skipped lines, shown at the right place in the log. */
export type Entry = { seq: number; text: string; notice?: true }
export type Position = { stream: string; after: number }
/** `reset` means: replace what is on screen, because we can't continue from the given position. */
export type Update = { stream: string; next: number; reset: boolean; entries: Entry[] }

type Stream = {
  id: string
  entries: Entry[]
  size: number
  next: number
  cursor: Cursor
  usedAt: number
  readAt: number
  waitMs: number
  error: unknown
  reading: Promise<void> | null
}

const READ_EVERY_MS = 2_500
const MAX_WAIT_MS = 60_000
const IDLE_MS = 10 * 60_000
const MAX_ENTRIES = 2_000
const MAX_CHARS = 1_000_000

export const describeRotation = 'The log file was replaced or emptied'
export const describeSkip = (bytes: number) =>
  `${bytes < 1024 ? `${bytes} bytes` : `${Math.round(bytes / 1024)} KB`} skipped, because the log is growing faster than we can read it`

/**
 * One shared reader per server. However many tabs are open, the server is read at most once
 * every few seconds, and only while someone is watching. Recent lines are kept in memory only
 * and are forgotten 10 minutes after the last viewer leaves.
 */
export class LogStreams {
  private streams = new Map<string, Stream>()

  constructor(private now = Date.now) {
    setInterval(() => this.forgetIdle(), 60_000).unref()
  }

  async poll(key: string, read: (cursor: Cursor) => Promise<LogChunk>, position?: Position): Promise<Update> {
    this.forgetIdle()
    let stream = this.streams.get(key)
    if (!stream) {
      stream = {
        id: randomUUID(),
        entries: [],
        size: 0,
        next: 0,
        cursor: FIRST_READ,
        usedAt: 0,
        readAt: -Infinity,
        waitMs: READ_EVERY_MS,
        error: null,
        reading: null,
      }
      this.streams.set(key, stream)
    }
    stream.usedAt = this.now()

    if (!stream.reading && this.now() - stream.readAt >= stream.waitMs) {
      stream.reading = this.read(stream, read)
    }
    await stream.reading
    if (stream.error) throw stream.error

    const oldest = stream.entries[0]?.seq ?? stream.next
    const canContinue =
      position !== undefined && position.stream === stream.id && position.after >= oldest && position.after <= stream.next
    return {
      stream: stream.id,
      next: stream.next,
      reset: !canContinue,
      entries: canContinue ? stream.entries.filter((e) => e.seq >= position.after) : stream.entries.slice(),
    }
  }

  private async read(stream: Stream, read: (cursor: Cursor) => Promise<LogChunk>) {
    stream.readAt = this.now()
    try {
      const chunk = await read(stream.cursor)
      if (chunk.rotated) this.add(stream, describeRotation, true)
      if (chunk.skippedBytes > 0) this.add(stream, describeSkip(chunk.skippedBytes), true)
      for (const line of chunk.lines) this.add(stream, line)
      // Moved only after success, so a failed read is simply tried again from the same place.
      stream.cursor = chunk.cursor
      stream.error = null
      stream.waitMs = READ_EVERY_MS
    } catch (err) {
      stream.error = err
      // AWS asked us to slow down: wait longer each time, up to a minute.
      const tooMany = err instanceof UserError && err.status === 429
      stream.waitMs = tooMany ? Math.min(Math.max(stream.waitMs * 2, 10_000), MAX_WAIT_MS) : READ_EVERY_MS
    } finally {
      stream.reading = null
    }
  }

  private add(stream: Stream, text: string, notice?: true) {
    stream.entries.push({ seq: stream.next++, text, ...(notice && { notice }) })
    stream.size += text.length
    while (stream.entries.length > MAX_ENTRIES || (stream.size > MAX_CHARS && stream.entries.length > 1)) {
      stream.size -= stream.entries.shift()!.text.length
    }
  }

  private forgetIdle() {
    for (const [key, stream] of this.streams) {
      if (!stream.reading && this.now() - stream.usedAt > IDLE_MS) this.streams.delete(key)
    }
  }
}
