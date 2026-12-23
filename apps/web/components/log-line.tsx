import { memo } from 'react'

// "ERROR", "level=fatal" and "TypeError: ..." count as problems. "0 errors" doesn't.
const LEVEL = /\b(error|fatal|critical|panic|severe)\b/i
const EXCEPTION = /[A-Za-z](Error|Exception)\b/ // capital letter needed, so "onerror" doesn't count
const isProblem = (text: string) => LEVEL.test(text) || EXCEPTION.test(text)

type Props = { entry: { text: string; notice?: boolean }; query: string }

/** One line of a log, live or saved. */
export const LogLine = memo(function LogLine({ entry, query }: Props) {
  if (entry.notice) return <div className="log-notice">— {entry.text} —</div>
  return <div className={isProblem(entry.text) ? 'problem' : undefined}>{highlight(entry.text, query) || ' '}</div>
})

/** Marks every match. Text stays text: React never turns it into HTML. */
function highlight(text: string, query: string) {
  if (!query) return text
  const pattern = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}
