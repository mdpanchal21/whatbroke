import { describe, expect, it } from 'vitest'
import { detectProblems, isProblem } from '../../src/modules/problems/detect-problems.js'

const find = (log: string) => detectProblems(log.split('\n'), true).problems
const titles = (log: string) => find(log).map((p) => p.title)
const same = (a: string, b: string) => find(a)[0]!.fingerprint === find(b)[0]!.fingerprint

const NODE = (
  time: string,
  line = 25,
) => `2026-12-23T${time}Z ERROR TypeError: Cannot read properties of undefined (reading 'number')
    at chargeCard (file:///demo/server.js:${line}:21)
    at Server.emit (node:events:514:28)`

describe('what counts as a problem', () => {
  it.each([
    '2026-12-23 10:00:00 ERROR Payment failed',
    'level=error msg="no disk space"',
    'TypeError: x is not a function',
    'java.lang.NullPointerException',
    '{"level":50,"msg":"pino error"}',
    '{"severity":"CRITICAL","message":"down"}',
    '{"error":"no level here"}',
  ])('yes: %s', (line) => expect(isProblem(line)).toBe(true))

  it.each([
    'GET /orders 200',
    'finished with 0 errors',
    '2026-12-23 10:00:00 INFO Sending the error report',
    'level=info msg="error page shown"',
    '{"level":30,"msg":"no error"}',
    '{"level":"info","error":null}',
    '    throw new Error("a line of code")',
    '',
  ])('no: %s', (line) => expect(isProblem(line)).toBe(false))
})

describe('grouping lines into one error', () => {
  it('Node: the stack trace belongs to the error, and the next log line does not', () => {
    const [problem, ...rest] = find(`${NODE('10:00:00.123')}\n2026-12-23T10:00:01Z INFO POST /pay 500`)
    expect(rest).toEqual([])
    expect(problem!.title).toBe("TypeError: Cannot read properties of undefined (reading 'number')")
    expect(problem!.trace).toBe(NODE('10:00:00.123'))
  })

  it('Node: a crash prints its code first, but is still one problem', () => {
    const crash = `/app/server.js:5
    throw new Error('no config')
    ^

Error: no config
    at Object.<anonymous> (/app/server.js:5:11) {
  code: 'E_CONFIG'
}

Node.js v24.0.0`
    expect(titles(crash)).toEqual(['Error: no config'])
    expect(find(crash)[0]!.trace).toMatch(/^Error[^]*\}$/)
  })

  it('Python: the title is the error at the end of the traceback', () => {
    const trace = (user: number) => `Traceback (most recent call last):
  File "/app/main.py", line 10, in <module>
    run()
  File "/app/pay.py", line 4, in run
    raise Refused("user ${user}")
pay.Refused: user ${user}`
    expect(titles(`${trace(7)}\nINFO:root:next`)).toEqual(['pay.Refused: user 7'])
    expect(same(trace(7), trace(12345))).toBe(true)
    expect(titles(`ERROR:root:Payment failed\n${trace(7)}`)).toEqual(['root:Payment failed'])
    expect(
      find(`${trace(1)}\n\nDuring handling of the above exception, another exception occurred:\n\n${trace(2)}`),
    ).toHaveLength(1)
  })

  it('Java: message, exception, stack and cause are one problem', () => {
    const java = `2026-12-23 10:00:00,123 ERROR [main] Payment failed
java.lang.IllegalStateException: card refused
\tat com.shop.Pay.run(Pay.java:42)
Caused by: java.io.IOException: closed
\t... 3 more
2026-12-23 10:00:01,000 INFO [main] ok`
    expect(find(java)).toHaveLength(1)
    expect(titles(java)).toEqual(['[main] Payment failed'])
    expect(find(java)[0]!.trace).toContain('... 3 more')
    expect(same(java, java.replace('java.lang.IllegalStateException', 'java.lang.OutOfMemoryException'))).toBe(false)
  })

  it('Go: a panic keeps its trace', () => {
    const go = `panic: runtime error: index out of range [5] with length 3

goroutine 1 [running]:
main.main()
\t/app/main.go:8 +0x1d
exit status 2`
    expect(find(go)).toHaveLength(1)
    expect(find(go)[0]!.trace).toContain('main.go:8')
  })

  it('JSON: uses the message and the stack inside', () => {
    const stack = 'Error: card refused\n    at pay (/app/pay.js:9:1)'
    const line = (id: number) =>
      JSON.stringify({ level: 50, time: id, msg: 'Payment failed', err: { message: 'card refused', stack } })
    const [problem] = find(line(1))
    expect(problem!.title).toBe('Payment failed: card refused')
    expect(problem!.trace).toContain('    at pay (/app/pay.js:9:1)')
    expect(same(line(1), line(2))).toBe(true)
  })

  it('two errors in a row stay two', () => {
    expect(titles('TypeError: a\n    at x\nRangeError: b\n    at y\nERROR c\nERROR d')).toEqual([
      'TypeError: a',
      'RangeError: b',
      'c',
      'd',
    ])
  })
})

describe('the same error', () => {
  it('is recognised with another time, line number or ID', () => {
    expect(same(NODE('10:00:00.123'), NODE('23:59:59.999', 31))).toBe(true)
    expect(
      same(
        'ERROR order 4af5a543-de3f-48e2-bd61-69ab7432f25c not found',
        'ERROR order 11111111-de3f-48e2-bd61-69ab7432f25c not found',
      ),
    ).toBe(true)
    expect(same('ERROR job deadbeef01 failed after 12ms', 'ERROR job 0badf00d99 failed after 7ms')).toBe(true)
  })

  it('is different with another message or place', () => {
    expect(same('ERROR no disk space', 'ERROR no memory')).toBe(false)
    expect(same(NODE('10:00:00'), NODE('10:00:00').replace('chargeCard', 'refund'))).toBe(false)
  })
})

describe('an error at the end of what was read', () => {
  it('stays open until something else follows or nothing more comes', () => {
    const [first, ...trace] = NODE('10:00:00').split('\n')
    const start = detectProblems(['INFO ok', first!], false)
    expect(start).toEqual({ problems: [], open: [first] })
    const more = detectProblems([...start.open, ...trace], false)
    expect(more.open).toHaveLength(3)
    expect(detectProblems([...more.open, 'INFO next'], false)).toMatchObject({
      problems: [{ trace: NODE('10:00:00') }],
      open: [],
    })
    expect(detectProblems(more.open, true)).toMatchObject({ problems: [{ trace: NODE('10:00:00') }], open: [] })
  })

  it('does not wait for an endless trace', () => {
    expect(detectProblems(['ERROR x', ...Array<string>(300).fill('    at y')], false)).toMatchObject({ open: [], problems: [{}] })
    expect(detectProblems([`ERROR ${'x'.repeat(60_000)}`], false).open).toEqual([])
  })

  it('stays fast on very long, awkward lines', () => {
    const started = performance.now()
    for (const part of ['a', '(', 'Error', 'error ', '1', 'a1', '{"', '[', 'x.', '    at ', '2026-12-23 ', 'ERROR ']) {
      const line = part.repeat(Math.ceil(20_000 / part.length))
      detectProblems([line, 'panic: x', line, `ERROR ${line}`, line], true)
    }
    expect(performance.now() - started).toBeLessThan(2_000)
  })
})
