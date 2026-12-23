import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthForm } from '@/components/auth-form'
import { PasswordField } from '@/components/password-field'
import { ForgotPasswordForm, ResetPasswordForm } from '@/components/reset-password-forms'
import { answer, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
afterEach(() => void (window.location.hash = ''))
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('show password button', () => {
  it('shows and hides what was typed, without sending the form', () => {
    const submit = vi.fn()
    render(
      <form onSubmit={submit}>
        <PasswordField label="Password" name="password" />
      </form>,
    )
    const box = screen.getByLabelText<HTMLInputElement>('Password')
    type('Password', 'my secret')
    expect(box.type).toBe('password')
    click('Show password')
    expect([box.type, box.value]).toEqual(['text', 'my secret'])
    click('Hide password')
    expect(box.type).toBe('password')
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('forgot password', () => {
  it('is linked from the login form only', () => {
    const { unmount } = render(<AuthForm mode="login" />)
    expect(screen.getByRole('link', { name: 'Forgot password?' }).getAttribute('href')).toBe('/forgot-password')
    unmount()
    render(<AuthForm mode="signup" />)
    expect(screen.queryByRole('link', { name: 'Forgot password?' })).toBeNull()
  })

  it('asks for a link, without saying whether the account exists', async () => {
    answer(204)
    render(<ForgotPasswordForm />)
    type('Email', 'a@test.dev')
    click('Send link')
    expect((await screen.findByRole('status')).textContent).toContain('If a@test.dev has an account')
    expect(lastRequest()).toEqual(['POST', '/api/auth/forgot-password', { email: 'a@test.dev' }])
  })

  it('shows an error when emails are not set up', async () => {
    answer(503, { error: 'This site cannot send emails yet.' })
    render(<ForgotPasswordForm />)
    type('Email', 'a@test.dev')
    click('Send link')
    expect((await screen.findByRole('alert')).textContent).toBe('This site cannot send emails yet.')
  })

  it('sends the token of the link with the new password, then opens the app', async () => {
    window.location.hash = '#the-token'
    answer(204)
    render(<ResetPasswordForm />)
    type('New password', 'battery staple')
    click('Save password')
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/connections'))
    expect(lastRequest()).toEqual(['POST', '/api/auth/reset-password', { token: 'the-token', newPassword: 'battery staple' }])
  })

  it('stays on the page when the link has expired', async () => {
    answer(400, { error: 'This link has expired.' })
    render(<ResetPasswordForm />)
    type('New password', 'battery staple')
    click('Save password')
    expect((await screen.findByRole('alert')).textContent).toBe('This link has expired.')
    expect(router.replace).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toBeTruthy()
  })
})
