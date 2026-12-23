'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, send } from './client-api'

export type Entry = { seq: number; text: string; notice?: true }
type Update = { stream: string; next: number; reset: boolean; entries: Entry[] }

const EVERY_MS = 3_000
const MAX_RETRY_MS = 30_000
const KEEP = 5_000

/** Asks for new log lines every few seconds, only while the page is visible and not paused. */
export function useLiveLog(serverId: string) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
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
        if (update.reset) setEntries(update.entries)
        else if (update.entries.length) setEntries((old) => [...(old ?? []), ...update.entries].slice(-KEEP))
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
  return { entries, error, paused, setPaused, stopped, retry }
}
