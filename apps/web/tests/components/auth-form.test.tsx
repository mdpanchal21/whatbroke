import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AuthForm } from '@/components/auth-form'
import { answer, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))

const submit = (button: string) => {
  const name = screen.queryByLabelText('Name')
  if (name) fireEvent.change(name, { target: { value: 'Asha' } })
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'a@test.dev' } })
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct horse' } })
  fireEvent.click(screen.getByRole('button', { name: button }))
}

describe('login and signup forms', () => {
  it.each([
    ['login', 'Log in', {}],
    ['signup', 'Create account', { name: 'Asha' }],
  ] as const)('%s sends the form, then opens the connections page', async (mode, button, extra) => {
    answer(200, { user: {} })
    render(<AuthForm mode={mode} />)
    submit(button)
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/connections'))
    expect(lastRequest()).toEqual(['POST', `/api/auth/${mode}`, { ...extra, email: 'a@test.dev', password: 'correct horse' }])
  })

  it.each([
    ['login', ['email', 'password']],
    ['signup', ['name', 'email', 'password']],
  ] as const)('%s needs every field', (mode, names) => {
    render(<AuthForm mode={mode} />)
    const inputs = [...document.querySelectorAll('input')]
    expect(inputs.map((i) => i.name)).toEqual(names)
    expect(inputs.every((i) => i.required)).toBe(true)
  })

  it('shows why it failed, stays on the page, and can be sent again', async () => {
    answer(401, { error: 'Wrong email or password' })
    render(<AuthForm mode="login" />)
    submit('Log in')
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong email or password')
    expect(router.replace).not.toHaveBeenCalled()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Log in' }).disabled).toBe(false)
  })

  it('never puts the password in the address bar if JavaScript has not loaded yet', () => {
    render(<AuthForm mode="login" />)
    expect(document.querySelector('form')!.method).toBe('post')
  })
})
