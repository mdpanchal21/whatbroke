import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SavedLogView } from '@/components/saved-log-view'
import { answer, fetchMock, lastRequest } from '../helpers/browser'

const line = (id: number, text: string, extra = {}) => ({
  id,
  text,
  notice: false,
  savedAt: '2026-12-23T10:00:00.000Z',
  ...extra,
})
const page = (lines: ReturnType<typeof line>[], extra = {}) => ({ saving: true, hasOlder: false, lines, ...extra })
const open = () => render(<SavedLogView serverId="s-1" name="shop-server" connectionId="c-1" />)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } })
const logText = () => [...document.querySelectorAll('.log > div:not(.log-time):not(.log-older)')].map((d) => d.textContent)
const urls = () => fetchMock.mock.calls.map(([url]) => url)

describe('saved log page', () => {
  it('shows saved lines like the live log, as text and never as HTML', async () => {
    answer(200, page([line(1, 'ok'), line(2, 'ERROR <img src=x>'), line(3, 'log replaced', { notice: true })]))
    open()
    await screen.findByText('3 lines shown')
    expect(logText()).toEqual(['ok', 'ERROR <img src=x>', '— log replaced —'])
    expect(document.querySelectorAll('.problem')).toHaveLength(1)
    expect(document.querySelector('.log img')).toBeNull()
    expect(document.querySelectorAll('.log-time')).toHaveLength(1)
  })

  it('loads older lines on top until there are none', async () => {
    answer(200, page([line(11, 'new')], { hasOlder: true }))
    open()
    await screen.findByText('new')
    answer(200, page([line(10, 'old')]))
    click('Load older')
    await screen.findByText('2 lines shown')
    expect(logText()).toEqual(['old', 'new'])
    expect(urls()[1]).toBe('/api/servers/s-1/saved-log?before=11')
    expect(screen.queryByRole('button', { name: 'Load older' })).toBeNull()
  })

  it('searches once after typing stops, and filters by time', async () => {
    answer(200, page([line(1, 'one')]))
    open()
    await screen.findByText('1 line shown')
    answer(200, page([line(2, 'Error & more')]))
    type('err')
    type('error &')
    await screen.findByText('1 matching line shown')
    expect(document.querySelector('mark')!.textContent).toBe('Error &')
    answer(200, page([]))
    fireEvent.change(screen.getByRole('combobox', { name: 'Time' }), { target: { value: '6' } })
    await screen.findByText('No saved lines match.')
    expect(urls().slice(1)).toEqual([
      '/api/servers/s-1/saved-log?search=error+%26',
      '/api/servers/s-1/saved-log?search=error+%26&hours=6',
    ])
  })

  it('ignores a slow answer to an older search', async () => {
    answer(200, page([line(1, 'first')]))
    open()
    await screen.findByText('first')
    let slow!: (r: Response) => void
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (slow = resolve)))
    type('a')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    answer(200, page([line(3, 'for b')]))
    type('b')
    await waitFor(() => expect(logText()).toEqual(['for b']))
    slow(new Response(JSON.stringify(page([line(2, 'for a')]))))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(logText()).toEqual(['for b'])
  })

  it.each([
    [true, 'Nothing is saved yet.'],
    [false, 'Nothing is saved for this server.'],
  ])('explains an empty page (saving: %s)', async (saving, text) => {
    answer(200, page([], { saving }))
    open()
    expect((await screen.findByText(new RegExp(text))).textContent).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'connection page' }) === null).toBe(saving)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete saved logs' }).disabled).toBe(true)
  })

  it('says that kept logs will still expire', async () => {
    answer(200, page([line(1, 'kept')], { saving: false }))
    open()
    expect(await screen.findByText(/Saving is off/)).toBeTruthy()
  })

  it('deletes only after a yes, then loads again', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    answer(200, page([line(1, 'one')]))
    open()
    await screen.findByText('one')
    click('Delete saved logs')
    expect(confirm.mock.lastCall![0]).toContain('shop-server')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    confirm.mockReturnValueOnce(true)
    answer(204)
    answer(200, page([]))
    click('Delete saved logs')
    expect(lastRequest()).toEqual(['DELETE', '/api/servers/s-1/saved-log', undefined])
    await screen.findByText(/Nothing is saved yet/)
  })

  it('shows a problem and can try again, or sends you to log in', async () => {
    answer(500, { error: 'Something went wrong.' })
    open()
    await screen.findByRole('alert')
    answer(401, { error: 'Please log in' })
    click('Try again')
    expect((await screen.findByRole('link', { name: 'Log in' })).getAttribute('href')).toBe('/login')
  })
})
