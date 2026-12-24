'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, send } from './client-api'

export type Entry = { seq: number; text: string; notice?: true }
/** Where the lines before the first loaded one are. Made by the API, and only sent back to it. */
type Older = { inode: string; before: string } | null
/** Without a reset, `older` is only there when it changed: null means that the file was replaced. */
type Update = { stream: string; next: number; reset: boolean; entries: Entry[]; older?: Older }
type Log = { entries: Entry[]; older: Older }

const EVERY_MS = 3_000
const MAX_RETRY_MS = 30_000
/** The oldest lines are dropped after this many. */
const KEEP = 10_000
/** Older lines can be added up to here. Far below KEEP, so new lines don't push them out right away. */
export const MAX_WITH_OLDER = 5_000

/** Asks for new log lines every few seconds, only while the page is visible and not paused. */
export function useLiveLog(serverId: string) {
  const [log, setLog] = useState<Log | null>(null)
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  /** Set when trying again can't help: logged out, or the server is gone. */
  const [stopped, setStopped] = useState<'login' | 'gone' | null>(null)
  const [attempt, setAttempt] = useState(0)
  const position = useRef<{ stream: string; next: number } | null>(null)

  useEffect(() => {
    if (paused || stopped) return
    let alive = true
    let running = false
    let wait = EVERY_MS
    let timer: ReturnType<typeof setTimeout> | undefined

    const tick = async () => {
      clearTimeout(timer)
      if (!alive || running || document.hidden) return
      running = true
      const started = Date.now()
      try {
        const p = position.current
        const update = await send<Update>('GET', `/servers/${serverId}/log${p ? `?stream=${p.stream}&after=${p.next}` : ''}`)
        // If the page was paused meanwhile, drop this reply. The position hasn't moved, so nothing is lost.
        if (!alive) return
        position.current = { stream: update.stream, next: update.next }
        if (update.reset) setLog({ entries: update.entries, older: update.older ?? null })
        else if (update.entries.length) {
          setLog((old) => ({
            entries: [...(old?.entries ?? []), ...update.entries].slice(-KEEP),
            older: update.older === null ? null : (old?.older ?? null),
          }))
        }
        setError('')
        wait = EVERY_MS
      } catch (err) {
        if (!alive) return
        const status = err instanceof ApiError ? err.status : 0
        setError(err instanceof Error ? err.message : 'Something went wrong.')
        if (status === 401 || status === 404) return setStopped(status === 401 ? 'login' : 'gone')
        wait = Math.min(wait * 2, MAX_RETRY_MS)
      } finally {
        running = false
      }
      timer = setTimeout(tick, Math.max(1_000, wait - (Date.now() - started)))
    }

    // Catch up at once when the tab is shown again or the network returns.
    const wake = () => void tick()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    void tick()
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [serverId, paused, stopped, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  /** Adds the lines before the first loaded one. Calls `beforeShow` just before they appear. */
  const older = log?.older ?? null
  const loadOlder = async (beforeShow: () => void) => {
    if (!older) return
    const query = new URLSearchParams(older)
    const page = await send<{ lines: string[]; older: Older }>('GET', `/servers/${serverId}/log/older?${query}`)
    beforeShow()
    setLog((now) => {
      // Unless the log started again or was replaced in the meantime.
      if (now?.older !== older) return now
      const first = (now.entries[0]?.seq ?? 0) - page.lines.length
      return { entries: [...page.lines.map((text, i) => ({ seq: first + i, text })), ...now.entries], older: page.older }
    })
  }
  return { entries: log?.entries ?? null, hasOlder: older !== null, loadOlder, error, paused, setPaused, stopped, retry }
}
