import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ChangePasswordForm } from '@/components/change-password-form'
import { answer, fetchMock, lastRequest } from '../helpers/browser'

const box = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label)
const fill = (current: string, next: string, repeat: string) => {
  fireEvent.change(box(/^Current password/), { target: { value: current } })
  fireEvent.change(box(/^New password(?! again)/), { target: { value: next } })
  fireEvent.change(box(/^New password again/), { target: { value: repeat } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

describe('change password', () => {
  it('sends both passwords, then says it worked and empties the form', async () => {
    answer(204)
    render(<ChangePasswordForm email="a@test.dev" />)
    fill('old password', 'new password', 'new password')
    expect((await screen.findByRole('status')).textContent).toBe('Your password was changed.')
    expect(lastRequest()).toEqual(['PUT', '/api/auth/password', { currentPassword: 'old password', newPassword: 'new password' }])
    expect(box(/^Current password/).value).toBe('')
  })

  it('notices a typing mistake without asking the server', async () => {
    render(<ChangePasswordForm email="a@test.dev" />)
    fill('old password', 'new password', 'new passwrod')
    expect((await screen.findByRole('alert')).textContent).toContain('not the same')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows why the server refused', async () => {
    answer(400, { error: 'Your current password is wrong' })
    render(<ChangePasswordForm email="a@test.dev" />)
    fill('wrong', 'new password', 'new password')
    expect((await screen.findByRole('alert')).textContent).toBe('Your current password is wrong')
    expect(screen.queryByRole('status')).toBeNull()
  })
})
