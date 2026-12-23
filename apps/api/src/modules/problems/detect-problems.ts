/** One error in the log: its first line and everything that belongs to it, such as the stack trace. */
export type FoundProblem = { fingerprint: string; title: string; trace: string }

const MAX_EVENT_LINES = 200
const MAX_OPEN_CHARS = 50_000
const MAX_TRACE_CHARS = 10_000
const MAX_TITLE_CHARS = 300

// "ERROR", "level=fatal" and "TypeError: ..." count as problems. "0 errors" doesn't. The website marks the same lines in red.
const LEVEL = /\b(?:error|fatal|critical|panic|severe)\b/i
const EXCEPTION = /[A-Za-z](?:Error|Exception)\b/
// "INFO Sending error report" is not a problem: the first level on the line decides.
const CALM = /\b(?:TRACE|DEBUG|INFO|NOTICE|WARN|WARNING)\b|\blevel=["']?(?:trace|debug|info|notice|warn)/

const TRACEBACK = /^Traceback \(most recent call last\)/
const STARTS_WITH_EXCEPTION = /^[\w.$]*(?:Error|Exception)\b/
const MORE = /^(?:Caused by:|Suppressed:|Traceback \(|During handling of|The above exception|[}\])]+[,;]?$)/
const GO_TRACE = /^(?:goroutine \d+|created by |[\w./*()-]+\(.*\)$)/

type Json = Record<string, unknown>

function parseJson(line: string): Json | null {
  if (!line.startsWith('{')) return null
  try {
    return JSON.parse(line) as Json
  } catch {
    return null
  }
}

/** JSON logs say how serious a line is in a field. In pino, 50 is an error and 60 is fatal. */
function jsonIsProblem(json: Json) {
  const level = json.level ?? json.severity ?? json.levelname
  if (typeof level === 'number') return level >= 50
  if (typeof level === 'string') return /^(?:err|fatal|crit|panic|severe|alert|emerg)/i.test(level)
  return Boolean(json.err ?? json.error ?? json.exception)
}

export function isProblem(line: string) {
  if (/^\s/.test(line)) return false // indented lines belong to the line above them
  const json = parseJson(line)
  if (json) return jsonIsProblem(json)
  const found = [line.search(LEVEL), line.search(EXCEPTION)].filter((i) => i >= 0)
  if (found.length === 0) return false
  const calm = line.search(CALM)
  return calm === -1 || calm > Math.min(...found)
}

/** An error whose lines are still being collected. */
class Event {
  lines: string[] = []
  /** Python prints the error itself last. Until then, every line belongs to the traceback. */
  private inTraceback = false
  finalLine = ''

  constructor(first: string) {
    this.add(first)
  }

  add(line: string) {
    if (this.lines.length < MAX_EVENT_LINES) this.lines.push(line)
    if (TRACEBACK.test(line)) this.inTraceback = true
    else if (this.inTraceback && line.trim() && !/^\s/.test(line)) {
      this.inTraceback = false
      this.finalLine = line
    }
  }

  continuesWith(line: string) {
    const first = this.lines[0]!
    if (/^\s+\S/.test(line) || MORE.test(line) || this.inTraceback) return true
    // Java and others: "ERROR Payment failed", then "java.lang.IllegalStateException: ..." on its own line.
    if (this.lines.length === 1 && STARTS_WITH_EXCEPTION.test(line) && !STARTS_WITH_EXCEPTION.test(first)) return true
    // Go puts an empty line after "panic: ...", and its function names are not indented. Python separates causes by one.
    return /\bpanic\b/.test(first) ? line === '' || GO_TRACE.test(line.slice(0, 500)) : line === '' && this.finalLine !== ''
  }
}

const TIME = String.raw`\d{4}[-/]\d\d[-/]\d\d(?:[T ]\d\d:\d\d(?::\d\d)?(?:[.,]\d+)?(?: ?(?:Z|UTC|[+-]\d\d:?\d\d))?)?|\d\d:\d\d:\d\d(?:[.,]\d+)?`
const PREFIX = new RegExp(
  String.raw`^[\s[(|,-]*(?:${TIME}|(?:ERROR|FATAL|CRITICAL|SEVERE)\b|\[(?:error|crit|alert|emerg)\])[\s\]|):,-]*`,
)

/** The message without its time and level, which the page shows separately. */
function clean(line: string) {
  let text = line
  for (let i = 0; i < 4; i++) text = text.replace(PREFIX, '')
  return text.trim() || line.trim()
}

/** Removes what differs each time the same error happens: numbers, IDs, and line numbers that move after a deploy. */
const withoutDetails = (text: string) =>
  text
    .slice(0, 1_000)
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/gi, '#')
    .replace(/\b0x[0-9a-f]+\b/gi, '#')
    .replace(/\b(?=[a-z]{0,40}\d)[0-9a-f]{8,}\b/gi, '#')
    .replace(/\d+/g, '#')

/** Where it happened: the first "at ..." line, or the last file in a Python traceback. */
function placeOf(lines: string[], python: boolean) {
  const line = python ? lines.findLast((l) => /^\s+File "/.test(l)) : lines.find((l) => /^\s+at /.test(l))
  return line?.trim() ?? ''
}

function describeJson(json: Json, line: string): { title: string; lines: string[] } {
  const err = json.err ?? json.error ?? json.exception
  const { message, stack } = (typeof err === 'object' && err !== null ? err : { message: err, stack: json.stack }) as Json
  const text = [json.msg ?? json.message ?? json.event, message].filter((m): m is string => typeof m === 'string' && m !== '')
  const title = [...new Set(text)].join(': ')
  return { title: title || line, lines: typeof stack === 'string' ? [line, ...stack.split('\n')] : [line] }
}

function describe(event: Event): FoundProblem {
  const first = event.lines[0]!
  const json = parseJson(first)
  const inJson = json && describeJson(json, first)
  const lines = inJson ? [...inJson.lines, ...event.lines.slice(1)] : event.lines
  const title = inJson?.title ?? clean(TRACEBACK.test(first) && event.finalLine ? event.finalLine : first)
  // "ERROR Payment failed" can have several causes, so the exception on the next lines counts too.
  const cause = event.finalLine || (STARTS_WITH_EXCEPTION.test(lines[1] ?? '') ? lines[1]! : '')
  return {
    title: title.slice(0, MAX_TITLE_CHARS),
    fingerprint: [title, cause, placeOf(lines, event.finalLine !== '')].map(withoutDetails).join('\n'),
    trace: lines.join('\n').trimEnd().slice(0, MAX_TRACE_CHARS),
  }
}

/**
 * Finds the errors in new log lines. The last one may still be growing when we read the log, so its lines come back as
 * `open`. Pass them in front of the next lines, or set `final` when nothing more is coming.
 */
export function detectProblems(lines: string[], final: boolean): { problems: FoundProblem[]; open: string[] } {
  const events: Event[] = []
  let current: Event | null = null
  for (const line of lines) {
    if (current?.continuesWith(line)) current.add(line)
    else {
      current = isProblem(line) || TRACEBACK.test(line) ? new Event(line) : null
      if (current) events.push(current)
    }
  }
  const canGrow = (e: Event) => e.lines.length < MAX_EVENT_LINES && e.lines.join('').length < MAX_OPEN_CHARS
  const open = current && !final && canGrow(current) ? events.pop()!.lines : []
  return { problems: events.map(describe), open }
}
