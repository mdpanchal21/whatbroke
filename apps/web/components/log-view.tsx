'use client'
import Link from 'next/link'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLiveLog, type Entry } from '@/lib/use-live-log'
import { StatusIcon } from './status'

// "ERROR", "level=fatal" and "TypeError: ..." count as problems. "0 errors" doesn't.
const LEVEL = /\b(error|fatal|critical|panic|severe)\b/i
const EXCEPTION = /[A-Za-z](Error|Exception)\b/ // capital letter needed, so "onerror" doesn't count
const isProblem = (text: string) => LEVEL.test(text) || EXCEPTION.test(text)

const Line = memo(function Line({ entry, query }: { entry: Entry; query: string }) {
  if (entry.notice) return <div className="log-notice">— {entry.text} —</div>
  return <div className={isProblem(entry.text) ? 'problem' : undefined}>{highlight(entry.text, query) || ' '}</div>
})

/** Marks every match. Text stays text: React never turns it into HTML. */
function highlight(text: string, query: string) {
  if (!query) return text
  const pattern = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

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
              <Line key={entry.seq} entry={entry} query={query} />
            ))}
          </div>
          {!atBottom && <button onClick={() => setAtBottom(true)}>Jump to newest ↓</button>}
        </div>
      )}
    </section>
  )
}
