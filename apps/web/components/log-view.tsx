'use client'
import Link from 'next/link'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLiveLog } from '@/lib/use-live-log'
import { LogLine } from './log-line'
import { StatusIcon } from './status'

export function LogView({ serverId }: { serverId: string }) {
  const { entries, error, paused, setPaused, stopped, retry } = useLiveLog(serverId)
  const [search, setSearch] = useState('')
  const [atBottom, setAtBottom] = useState(true)
  const box = useRef<HTMLDivElement>(null)

  const query = search.trim()
  const shown = useMemo(() => {
    const needle = query.toLowerCase()
    return (entries ?? []).filter((e) => !needle || (!e.notice && e.text.toLowerCase().includes(needle)))
  }, [entries, query])

  // Follow new lines, unless the user scrolled up to read.
  useLayoutEffect(() => {
    if (atBottom && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [shown, atBottom])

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
      {entries && (
        <p className="muted log-count">
          {query ? `${shown.length} of ${entries.length} lines match` : `${entries.length} lines loaded`}
        </p>
      )}
      {entries?.length === 0 && <p className="notice">The log file is empty. New lines will appear here.</p>}
      {shown.length > 0 && (
        <div className="log-frame">
          <div
            className="log"
            ref={box}
            tabIndex={0}
            role="region"
            aria-label="Log lines"
            onScroll={(e) => {
              const el = e.currentTarget
              setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
            }}
          >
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
