import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LogView } from '@/components/log-view'

type Reply = { status?: number; body: unknown }
const fetchMock = vi.fn<(url: string) => Promise<Response>>()
let seq = 0

const reply = ({ status = 200, body }: Reply) => new Response(JSON.stringify(body), { status })
const lines = (texts: string[], reset = false, extra = {}): Reply => {
  const entries = texts.map((text) => ({ seq: seq++, text }))
  return { body: { stream: 's1', next: seq, reset, entries, ...extra } }
}
const next = (r: Reply) => fetchMock.mockImplementationOnce(async () => reply(r))
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const logText = () => [...document.querySelectorAll('.log > div:not(.log-older)')].map((d) => d.textContent)
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  fireEvent(document, new Event('visibilitychange'))
}
const open = async (first: Reply) => {
  next(first)
  render(<LogView serverId="abc" />)
  await pass(0)
}

beforeEach(() => {
  seq = 0
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset().mockImplementation(async () => reply(lines([])))
})
afterEach(() => {
  cleanup()
  setHidden(false)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('log page', () => {
  it('adds new lines by itself, asking only for what is new', async () => {
    await open(lines(['one', 'two'], true))
    expect(logText()).toEqual(['one', 'two'])
    next(lines(['three']))
    await pass(3000)
    expect(logText()).toEqual(['one', 'two', 'three'])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/servers/abc/log', '/api/servers/abc/log?stream=s1&after=2'])
    expect(screen.getByRole('status').textContent).toBe('Live')
  })

  it('pauses without losing or repeating lines', async () => {
    await open(lines(['one'], true))
    // Pause while a request is on its way: its reply is dropped and asked for again later.
    let finish = (_: Response) => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    await pass(3000)
    fireEvent.click(screen.getByText('Pause'))
    const missed = lines(['two'])
    await act(async () => finish(reply(missed)))
    await pass(60_000)
    expect(logText()).toEqual(['one'])
    expect(fetchMock).toHaveBeenCalledTimes(2)

    next(missed)
    fireEvent.click(screen.getByText('Resume'))
    await pass(0)
    expect(logText()).toEqual(['one', 'two'])
    expect(fetchMock.mock.lastCall![0]).toContain('after=1')
  })

  it('stops while the tab is hidden and catches up when it is shown', async () => {
    await open(lines(['one'], true))
    setHidden(true)
    await pass(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    next(lines(['two']))
    setHidden(false)
    await pass(0)
    expect(logText()).toEqual(['one', 'two'])
  })

  it('keeps the lines on screen after an error, waits longer each time, then recovers', async () => {
    await open(lines(['one'], true))
    const offline = { status: 409, body: { error: 'This server is offline.' } }
    next(offline)
    next(offline)
    await pass(3000)
    expect(screen.getByRole('alert').textContent).toContain('This server is offline.')
    expect(logText()).toEqual(['one'])
    await pass(5000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await pass(1000)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    next(lines(['two']))
    fireEvent.click(screen.getByText('Try now'))
    await pass(0)
    expect(logText()).toEqual(['one', 'two'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each([
    [401, 'Log in'],
    [404, 'Go to your connections'],
  ])('stops asking after a %i', async (status, link) => {
    await open(lines(['one'], true))
    next({ status, body: { error: 'No' } })
    await pass(3000)
    expect(screen.getByText(link)).toBeTruthy()
    await pass(120_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('searches the loaded lines, treating special characters as text', async () => {
    await open(lines(['GET /a 200', 'POST /b (500)', 'get /c 200'], true))
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'GET' } })
    expect(logText()).toEqual(['GET /a 200', 'get /c 200'])
    expect(screen.getByText('2 of 3 lines match')).toBeTruthy()
    fireEvent.change(box, { target: { value: '(500)' } })
    expect(logText()).toEqual(['POST /b (500)'])
    expect(document.querySelector('mark')!.textContent).toBe('(500)')
  })

  it('highlights problems, and shows HTML in a log line as plain text', async () => {
    const html = '<img src=x onerror=alert(1)>'
    await open(lines(['INFO ok', 'ERROR bad', 'TypeError: x', 'done, 0 errors', html], true))
    expect([...document.querySelectorAll('.problem')].map((d) => d.textContent)).toEqual(['ERROR bad', 'TypeError: x'])
    expect(logText()).toContain(html)
    expect(document.querySelector('.log img')).toBeNull()
  })

  it("doesn't pull the user back down while they read older lines", async () => {
    await open(lines(['one'], true))
    const log = document.querySelector<HTMLElement>('.log')!
    Object.defineProperties(log, { scrollHeight: { value: 1000 }, clientHeight: { value: 200 } })
    log.scrollTop = 100
    fireEvent.scroll(log)
    next(lines(['two']))
    await pass(3000)
    expect(log.scrollTop).toBe(100)
    fireEvent.click(screen.getByText('Jump to newest ↓'))
    expect(log.scrollTop).toBe(1000)
  })

  it('keeps only the latest 10,000 lines', async () => {
    await open(
      lines(
        Array.from({ length: 9999 }, (_, i) => `${i}`),
        true,
      ),
    )
    next(lines(['a', 'b', 'c']))
    await pass(3000)
    expect(logText()).toHaveLength(10_000)
    expect(logText().at(-1)).toBe('c')
  }, 15_000)
})

describe('older lines', () => {
  const older = { inode: '7', before: '800' }
  const button = () => screen.queryByRole('button', { name: 'Load older' })
  const clickOlder = async () => {
    fireEvent.click(button()!)
    await pass(0)
  }

  it('adds them on top, page by page, while new lines keep coming', async () => {
    await open(lines(['five'], true, { older }))
    expect(screen.getByText('1 line loaded, and there are older ones')).toBeTruthy()
    next({ body: { lines: ['three', 'four'], older: { inode: '7', before: '300' } } })
    await clickOlder()
    expect(fetchMock.mock.lastCall![0]).toBe('/api/servers/abc/log/older?inode=7&before=800')
    next(lines(['six']))
    await pass(3000)
    expect(logText()).toEqual(['three', 'four', 'five', 'six'])
    next({ body: { lines: ['one', 'two'], older: null } })
    await clickOlder()
    expect(fetchMock.mock.lastCall![0]).toContain('before=300')
    expect(logText()).toEqual(['one', 'two', 'three', 'four', 'five', 'six'])
    expect(button()).toBeNull()
  })

  it('leaves the lines on screen where they are', async () => {
    await open(lines(['two'], true, { older }))
    const log = document.querySelector<HTMLElement>('.log')!
    Object.defineProperties(log, {
      scrollHeight: { get: () => logText().length * 1000 },
      clientHeight: { value: 200 },
    })
    log.scrollTop = 40
    fireEvent.scroll(log)
    next({ body: { lines: ['one'], older: null } })
    await clickOlder()
    expect(log.scrollTop).toBe(1040)
  })

  it('can look further back when no loaded line matches the search', async () => {
    await open(lines(['INFO ok'], true, { older }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'error' } })
    expect(logText()).toEqual([])
    next({ body: { lines: ['ERROR bad', 'INFO fine'], older: null } })
    await clickOlder()
    expect(logText()).toEqual(['ERROR bad'])
  })

  it('shows why it failed, and lets the user try again', async () => {
    await open(lines(['one'], true, { older }))
    next({ status: 409, body: { error: 'The read command in your AWS account is too old for this.' } })
    await clickOlder()
    expect(screen.getByRole('alert').textContent).toContain('too old')
    expect(logText()).toEqual(['one'])
    expect(button()).toBeTruthy()
  })

  it('drops older lines that arrive after the log started again', async () => {
    await open(lines(['one'], true, { older }))
    let finish = (_: Response) => {}
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    fireEvent.click(button()!)
    next(lines(['from a new stream'], true, { older: null }))
    await pass(3000)
    await act(async () => finish(reply({ body: { lines: ['old'], older: null } })))
    expect(logText()).toEqual(['from a new stream'])
  })

  it('stops offering them when the file is replaced, or when enough lines are loaded', async () => {
    await open(lines(['one'], true, { older }))
    next(lines(['replaced'], false, { older: null }))
    await pass(3000)
    expect(button()).toBeNull()
    next(lines(Array(5000).fill('x'), true, { older }))
    await pass(3000)
    expect(button()).toBeNull()
    expect(screen.getByText("This page can't load more than 5,000 lines.")).toBeTruthy()
  }, 15_000)
})
