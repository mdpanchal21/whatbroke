'use client'
import Link from 'next/link'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAction } from '@/lib/use-action'
import { MAX_WITH_OLDER, useLiveLog } from '@/lib/use-live-log'
import { LogLine } from './log-line'
import { StatusIcon } from './status'

export function LogView({ serverId }: { serverId: string }) {
  const { entries, hasOlder, loadOlder, error, paused, setPaused, stopped, retry } = useLiveLog(serverId)
  const older = useAction()
  const [search, setSearch] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  /** Distance to the bottom before older lines are added on top, so the lines on screen stay where they are. */
  const keepAt = useRef<number | null>(null)

  const query = search.trim()
  const shown = useMemo(() => {
    const needle = query.toLowerCase()
    return (entries ?? []).filter((e) => !needle || (!e.notice && e.text.toLowerCase().includes(needle)))
  }, [entries, query])

  // Follow new lines, unless the user scrolled up to read.
  useLayoutEffect(() => {
    if (!box.current) return
    if (keepAt.current !== null) box.current.scrollTop = box.current.scrollHeight - keepAt.current
    else if (atBottom) box.current.scrollTop = box.current.scrollHeight
    keepAt.current = null
  }, [shown, atBottom])

  const showOlder = () =>
    older.run(() =>
      loadOlder(() => {
        if (box.current) keepAt.current = box.current.scrollHeight - box.current.scrollTop
      }),
    )

  const status = stopped ? 'Stopped' : paused ? 'Paused' : error ? 'Trying again…' : entries ? 'Live' : 'Reading log…'
  return (
    <section aria-label="Log">
      <div className="row log-bar">
        <button disabled={stopped !== null} onClick={() => setPaused(!paused)}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <input
          type="search"
          aria-label="Search the loaded lines"
          placeholder="Search the loaded lines"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span className={`status ${status === 'Live' ? 'online' : ''}`} role="status">
          <StatusIcon kind={status === 'Live' ? 'good' : 'waiting'} />
          {status}
        </span>
      </div>
      {error && (
        <div className="notice" role="alert">
          {error}{' '}
          {stopped === 'login' ? (
            <Link href="/login">Log in</Link>
          ) : stopped === 'gone' ? (
            <Link href="/connections">Go to your connections</Link>
          ) : (
            !paused && <button onClick={retry}>Try now</button>
          )}
        </div>
      )}
      {older.error && <p role="alert">{older.error}</p>}
      {entries && (
        <p className="muted log-count">
          {query && `${shown.length.toLocaleString('en')} of `}
          {entries.length.toLocaleString('en')} {entries.length === 1 ? 'line' : 'lines'} {query ? 'match' : 'loaded'}
          {hasOlder && ', and there are older ones'}
        </p>
      )}
      {entries?.length === 0 && <p className="notice">The log file is empty. New lines will appear here.</p>}
      {(shown.length > 0 || hasOlder) && (
        <div className="log-frame">
          <div
            className="log"
            ref={box}
            tabIndex={0}
            role="region"
            aria-label="Log lines"
            onScroll={(e) => {
              const el = e.currentTarget
              keepAt.current = null
              setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
            }}
          >
            {entries && hasOlder && !stopped && (
              <div className="log-older">
                {entries.length < MAX_WITH_OLDER ? (
                  <button disabled={older.busy} onClick={showOlder}>
                    {older.busy ? 'Loading…' : 'Load older'}
                  </button>
                ) : (
                  `This page can't load more than ${MAX_WITH_OLDER.toLocaleString('en')} lines.`
                )}
              </div>
            )}
            {shown.map((entry) => (
              <LogLine key={entry.seq} entry={entry} query={query} />
            ))}
          </div>
          {!atBottom && <button onClick={() => setAtBottom(true)}>Jump to newest ↓</button>}
        </div>
      )}
    </section>
  )
}
