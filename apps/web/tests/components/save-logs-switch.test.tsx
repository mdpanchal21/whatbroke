import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SaveLogsSwitch } from '@/components/save-logs-switch'
import { answer, fetchMock, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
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
    render(<SaveLogsSwitch id="c-1" on={false} savedLines={0} />)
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
    render(<SaveLogsSwitch id="c-1" on savedLines={1234} />)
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
    render(<SaveLogsSwitch id="c-1" on savedLines={0} />)
    flip()
    click('Cancel')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()

    answer(500, { error: 'Something went wrong.' })
    flip()
    click('Yes, keep them')
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.')
  })
})
