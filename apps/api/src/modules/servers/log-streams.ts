import { randomUUID } from 'node:crypto'
import { UserError } from '../../shared/errors.js'
import { FIRST_READ, olderThan, type Before, type Cursor, type LogChunk } from '../../aws/log-output.js'

/** `notice` marks a message from us, such as skipped lines, shown at the right place in the log. */
export type Entry = { seq: number; text: string; notice?: true }
export type Position = { stream: string; after: number }
/**
 * `reset` means: replace what is on screen, because we can't continue from the given position.
 * `older` is where the lines before the first entry are. Null when there are none, or when the file was replaced.
 * Without a reset it is only sent when it changed.
 */
export type Update = { stream: string; next: number; reset: boolean; entries: Entry[]; older?: Before | null }

/** What one read added. Dropped as a whole, so we always know where the lines before the first one are. */
type Part = { entries: Entry[]; chars: number; older: Before | null; rotated: boolean }

type Stream = {
  id: string
  parts: Part[]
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
        parts: [],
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

    const entries = stream.parts.flatMap((p) => p.entries)
    const update = { stream: stream.id, next: stream.next }
    const oldest = entries[0]?.seq ?? stream.next
    if (position?.stream !== stream.id || position.after < oldest || position.after > stream.next) {
      const replaced = stream.parts.slice(1).some((p) => p.rotated)
      return { ...update, reset: true, entries, older: replaced ? null : (stream.parts[0]?.older ?? null) }
    }
    const { after } = position
    const replaced = stream.parts.some((p) => p.rotated && p.entries.at(-1)!.seq >= after)
    return { ...update, reset: false, entries: entries.filter((e) => e.seq >= after), ...(replaced && { older: null }) }
  }

  private async read(stream: Stream, read: (cursor: Cursor) => Promise<LogChunk>) {
    stream.readAt = this.now()
    try {
      const chunk = await read(stream.cursor)
      this.add(stream, chunk)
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

  private add(stream: Stream, chunk: LogChunk) {
    const notices = [
      ...(chunk.rotated ? [describeRotation] : []),
      ...(chunk.skippedBytes > 0 ? [describeSkip(chunk.skippedBytes)] : []),
    ]
    const entries: Entry[] = [
      ...notices.map((text) => ({ seq: stream.next++, text, notice: true as const })),
      ...chunk.lines.map((text) => ({ seq: stream.next++, text })),
    ]
    if (entries.length === 0) return
    const chars = entries.reduce((sum, e) => sum + e.text.length, 0)
    const { parts } = stream
    parts.push({ entries, chars, older: olderThan(chunk), rotated: chunk.rotated })

    let lines = parts.reduce((sum, p) => sum + p.entries.length, 0)
    let size = parts.reduce((sum, p) => sum + p.chars, 0)
    while (parts.length > 1 && (lines > MAX_ENTRIES || size > MAX_CHARS)) {
      const dropped = parts.shift()!
      lines -= dropped.entries.length
      size -= dropped.chars
      // "Skipped" and "replaced" say something about the lines above them, which are gone now.
      parts[0]!.entries = parts[0]!.entries.filter((e) => !e.notice)
      if (parts[0]!.entries.length === 0) parts.shift()
    }
  }

  private forgetIdle() {
    for (const [key, stream] of this.streams) {
      if (!stream.reading && this.now() - stream.usedAt > IDLE_MS) this.streams.delete(key)
    }
  }
}
