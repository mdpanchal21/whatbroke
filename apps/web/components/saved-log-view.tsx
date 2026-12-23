'use client'
import Link from 'next/link'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError, send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'
import { LogLine } from './log-line'

type SavedLine = { id: number; text: string; notice: boolean; savedAt: string }
type Page = { saving: boolean; lines: SavedLine[]; hasOlder: boolean }
type Filter = { search: string; hours: string }
/** The filter belongs to these lines. What the user typed may already be newer. */
type Loaded = Page & Filter

const TYPING_MS = 300
const TIMES = [
  ['', 'Last 7 days'],
  ['24', 'Last 24 hours'],
  ['6', 'Last 6 hours'],
  ['1', 'Last hour'],
]

const hourOf = (line: SavedLine) => line.savedAt.slice(0, 13)
const showTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export function SavedLogView({ serverId, name, connectionId }: { serverId: string; name: string; connectionId: string }) {
  const [search, setSearch] = useState('')
  const [hours, setHours] = useState('')
  const [page, setPage] = useState<Loaded | null>(null)
  const [problem, setProblem] = useState<{ message: string; login: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const { busy, error, run } = useAction()
  const box = useRef<HTMLDivElement>(null)
  /** Distance to the bottom before older lines were added on top. Null means: go to the newest line. */
  const keepAt = useRef<number | null>(null)
  const query = search.trim()

  const get = (filter: Filter, before?: number) => {
    const params = new URLSearchParams()
    if (filter.search) params.set('search', filter.search)
    if (filter.hours) params.set('hours', filter.hours)
    if (before) params.set('before', String(before))
    return send<Page>('GET', `/servers/${serverId}/saved-log${params.size ? `?${params}` : ''}`)
  }

  useEffect(() => {
    let current = true // false once the filter changed again, so a slow old reply can't replace a newer one
    const load = async () => {
      try {
        const filter = { search: query, hours }
        const loaded = await get(filter)
        if (!current) return
        keepAt.current = null
        setPage({ ...loaded, ...filter })
        setProblem(null)
      } catch (err) {
        if (!current) return
        const message = err instanceof Error ? err.message : 'Something went wrong.'
        setProblem({ message, login: err instanceof ApiError && err.status === 401 })
      }
    }
    const timer = setTimeout(load, query ? TYPING_MS : 0)
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `get` only depends on the values listed here
  }, [serverId, query, hours, attempt])

  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight - (keepAt.current ?? 0)
  }, [page])

  const loadOlder = () =>
    run(async () => {
      const older = await get(page!, page!.lines[0]!.id)
      if (box.current) keepAt.current = box.current.scrollHeight - box.current.scrollTop
      // Unless another search replaced the lines in the meantime.
      setPage((now) => (now === page ? { ...page!, lines: [...older.lines, ...page!.lines], hasOlder: older.hasOlder } : now))
    })

  const remove = () => {
    const question = `Delete everything saved for ${name}? This can't be undone. The log file on your server is not changed.`
    if (!window.confirm(question)) return
    void run(async () => {
      await send('DELETE', `/servers/${serverId}/saved-log`)
      setAttempt((n) => n + 1)
    })
  }

  const filtered = Boolean(page?.search || page?.hours)
  const settings = <Link href={`/connections/${connectionId}/settings`}>connection&apos;s settings</Link>
  return (
    <section aria-label="Saved log">
      <div className="row log-bar">
        <input
          type="search"
          aria-label="Search saved lines"
          placeholder="Search saved lines"
          maxLength={200}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Time" value={hours} onChange={(e) => setHours(e.target.value)}>
          {TIMES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button onClick={() => setAttempt((n) => n + 1)}>Refresh</button>
        <button className="danger" disabled={busy || !page || (page.lines.length === 0 && !filtered)} onClick={remove}>
          Delete saved logs
        </button>
      </div>
      {problem && (
        <div className="notice" role="alert">
          {problem.message}{' '}
          {problem.login ? (
            <Link href="/login">Log in</Link>
          ) : (
            <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!page && !problem && <p role="status">Loading saved lines…</p>}
      {page && page.lines.length > 0 && !page.saving && (
        <p className="notice">
          Saving is off, so nothing new is added here. The lines you kept are deleted 7 days after they were saved. You can turn
          saving on again in the {settings}.
        </p>
      )}
      {page?.lines.length === 0 && (
        <p className="notice" role="status">
          {filtered ? (
            'No saved lines match.'
          ) : page.saving ? (
            'Nothing is saved yet. New lines show up here about 30 seconds after your app writes them. Choose Refresh to look again.'
          ) : (
            <>Nothing is saved for this server. Turn on Save logs in the {settings}.</>
          )}
        </p>
      )}
      {page && page.lines.length > 0 && (
        <>
          <p className="muted log-count" role="status">
            {page.lines.length.toLocaleString('en')} {filtered && 'matching '}
            {page.lines.length === 1 ? 'line' : 'lines'} shown
            {page.hasOlder ? ', and there are older ones' : ''}
          </p>
          <div className="log" ref={box} tabIndex={0} role="region" aria-label="Saved log lines">
            {page.hasOlder && (
              <div className="log-older">
                <button disabled={busy} onClick={loadOlder}>
                  {busy ? 'Loading…' : 'Load older'}
                </button>
              </div>
            )}
            {page.lines.map((line, i) => (
              <Fragment key={line.id}>
                {(i === 0 || hourOf(line) !== hourOf(page.lines[i - 1]!)) && (
                  <div className="log-time">Saved {showTime(line.savedAt)}</div>
                )}
                <LogLine entry={line} query={page.search} />
              </Fragment>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
