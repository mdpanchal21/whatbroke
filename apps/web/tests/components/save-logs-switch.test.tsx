import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SaveLogsSwitch } from '@/components/save-logs-switch'
import { answer, fetchMock, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
const SAVED = { lines: 0, secondsSinceRead: null, problems: [] }
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const flip = () => fireEvent.click(screen.getByRole('switch', { name: 'Save logs' }))

// The pretend browser can't open a dialog yet.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})

describe('save logs switch', () => {
  it('turns on without a question', async () => {
    answer(204)
    render(<SaveLogsSwitch id="c-1" on={false} saved={SAVED} anyOnline />)
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
    flip()
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(lastRequest()).toEqual(['PUT', '/api/connections/c-1/save-logs', { enabled: true }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    ['Yes, keep them', true],
    ['No, delete them', false],
  ])('asks before turning off: %s', async (choice, keep) => {
    answer(204)
    render(<SaveLogsSwitch id="c-1" on saved={{ ...SAVED, lines: 1234 }} anyOnline />)
    expect(screen.getByText('1,234 lines saved')).toBeTruthy()
    flip()
    expect(screen.getByRole('dialog', { name: 'Do you want to keep your old logs?' })).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    click(choice)
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(lastRequest()).toEqual(['PUT', '/api/connections/c-1/save-logs', { enabled: false, keep }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('changes nothing after Cancel, and shows an error when it fails', async () => {
    render(<SaveLogsSwitch id="c-1" on saved={SAVED} anyOnline />)
    flip()
    click('Cancel')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()

    answer(500, { error: 'Something went wrong.' })
    flip()
    click('Yes, keep them')
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.')
  })

  it.each([
    [null, true, 'Waiting for the first read'],
    [1, true, 'Last read 1 second ago'],
    [150, true, 'Last read 2 minutes ago'],
    [7300, true, 'Last read 2 hours ago'],
    [7300, false, 'No server is online, so there is nothing to read'],
  ])('says how saving is going: %s seconds, online %s', (secondsSinceRead, anyOnline, text) => {
    render(<SaveLogsSwitch id="c-1" on saved={{ ...SAVED, secondsSinceRead }} anyOnline={anyOnline} />)
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('names the server that cannot be saved, but only while saving is on', () => {
    const saved = { ...SAVED, problems: [{ instanceId: 'i-1', name: 'shop-server', message: 'The log file was not found.' }] }
    const { rerender } = render(<SaveLogsSwitch id="c-1" on saved={saved} anyOnline />)
    expect(screen.getByRole('alert').textContent).toBe('Not saving shop-server: The log file was not found. We keep trying.')
    rerender(<SaveLogsSwitch id="c-1" on={false} saved={saved} anyOnline />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('updates itself only while saving is on', () => {
    vi.useFakeTimers()
    const { rerender } = render(<SaveLogsSwitch id="c-1" on saved={SAVED} anyOnline />)
    vi.advanceTimersByTime(15_000)
    expect(router.refresh).toHaveBeenCalledTimes(1)
    rerender(<SaveLogsSwitch id="c-1" on={false} saved={SAVED} anyOnline />)
    vi.advanceTimersByTime(60_000)
    expect(router.refresh).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})
