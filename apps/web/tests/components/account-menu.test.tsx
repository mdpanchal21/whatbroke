import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AccountMenu } from '@/components/account-menu'
import { answer, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
const root = document.documentElement
afterEach(() => {
  delete root.dataset.theme
  document.cookie = 'theme=; path=/; max-age=0'
})
// jsdom can't open popovers. The tests look inside the closed menu, and send the event of a menu that opens.
const open = () => fireEvent(document.getElementById('account-menu')!, new Event('toggle'))
const theme = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name, hidden: true })

describe('account menu', () => {
  it('shows the name, is opened by its button, and leads to the settings', () => {
    const { rerender } = render(<AccountMenu name="" />)
    expect(screen.getByRole('button', { name: 'account menu' }).textContent).toBe('')
    rerender(<AccountMenu name="Asha" />)
    expect(screen.getByText('Asha')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Asha account menu' }).getAttribute('popovertarget')).toBe('account-menu')
    expect(screen.getByRole('link', { name: 'Account settings', hidden: true }).getAttribute('href')).toBe('/settings')
  })

  it('shows the theme in use, and remembers a new choice', () => {
    root.dataset.theme = 'dark'
    render(<AccountMenu name="Asha" />)
    open()
    expect(theme('Dark').checked).toBe(true)
    fireEvent.click(theme('Light'))
    expect([theme('Light').checked, root.dataset.theme, document.cookie]).toEqual([true, 'light', 'theme=light'])
    fireEvent.click(theme('Same as my device'))
    expect([theme('Same as my device').checked, root.dataset.theme, document.cookie]).toEqual([true, undefined, ''])
  })

  it('logs out', async () => {
    answer(204)
    render(<AccountMenu name="Asha" />)
    fireEvent.click(screen.getByRole('button', { name: 'Log out', hidden: true }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'))
    expect(lastRequest()).toEqual(['POST', '/api/auth/logout', undefined])
  })
})
