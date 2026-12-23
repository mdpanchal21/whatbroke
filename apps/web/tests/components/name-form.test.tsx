import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NameForm } from '@/components/name-form'
import { answer, lastRequest, router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))
const save = (name: string) => {
  fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: name } })
  fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
}

describe('name form', () => {
  it('starts with the current name, saves a new one, and updates the top bar', async () => {
    answer(204)
    render(<NameForm name="Asha" email="a@test.dev" />)
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe('Asha')
    const email = screen.getByLabelText<HTMLInputElement>('Email')
    expect([email.value, email.disabled]).toEqual(['a@test.dev', true])
    save('Asha Rao')
    expect((await screen.findByRole('status')).textContent).toBe('Your name was saved.')
    expect(lastRequest()).toEqual(['PUT', '/api/auth/name', { name: 'Asha Rao' }])
    expect(router.refresh).toHaveBeenCalled()
  })

  it('shows why the server refused', async () => {
    answer(400, { error: 'Enter your name' })
    render(<NameForm name="" email="a@test.dev" />)
    save('x')
    expect((await screen.findByRole('alert')).textContent).toBe('Enter your name')
    expect(screen.queryByRole('status')).toBeNull()
  })
})
