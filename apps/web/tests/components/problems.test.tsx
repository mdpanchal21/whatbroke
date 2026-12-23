import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MainMenu } from '@/components/main-menu'
import { AutoRefresh, FixedButton, LocalTime } from '@/components/problem-parts'
import { ago } from '@/lib/ago'
import { answer, lastRequest, router } from '../helpers/browser'

let path = '/'
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => path }))

describe('problems', () => {
  it.each([
    [false, 'Mark as fixed'],
    [true, 'Open again'],
  ])('can be marked (fixed now: %s)', async (fixed, name) => {
    answer(204)
    render(<FixedButton id="p-1" fixed={fixed} />)
    fireEvent.click(screen.getByRole('button', { name }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(lastRequest()).toEqual(['PUT', '/api/problems/p-1/fixed', { fixed: !fixed }])
  })

  it('shows an error when marking fails', async () => {
    answer(500, { error: 'Something went wrong.' })
    render(<FixedButton id="p-1" fixed={false} />)
    fireEvent.click(screen.getByRole('button'))
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.')
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('update by themselves', () => {
    vi.useFakeTimers()
    const { unmount } = render(<AutoRefresh />)
    vi.advanceTimersByTime(30_000)
    unmount()
    vi.advanceTimersByTime(30_000)
    expect(router.refresh).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('show times people can read', () => {
    render(<LocalTime iso="2026-12-23T10:00:00.000Z" />)
    expect(document.querySelector('time')!.textContent).toMatch(/Dec 2026/)
    expect([0, 1, 59, 60, 7200, 200_000].map(ago)).toEqual([
      '0 seconds ago',
      '1 second ago',
      '59 seconds ago',
      '1 minute ago',
      '2 hours ago',
      '2 days ago',
    ])
  })
})

describe('main menu', () => {
  it.each([
    ['/connections/c-1/settings', 'Connections'],
    ['/servers/s-1', 'Connections'],
    ['/problems/p-1', 'Problems'],
  ])('marks where you are: %s', (at, name) => {
    path = at
    render(<MainMenu />)
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current'))
    expect(current.map((a) => a.textContent)).toEqual([name])
  })
})
