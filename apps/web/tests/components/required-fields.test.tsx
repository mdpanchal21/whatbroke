import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CodeForm, NewConnectionForm } from '@/components/actions'
import { AuthForm } from '@/components/auth-form'
import { ChangePasswordForm } from '@/components/change-password-form'
import { NewCodeForm, RenameForm } from '@/components/connection-settings'
import { NameForm } from '@/components/name-form'
import { ForgotPasswordForm, ResetPasswordForm } from '@/components/reset-password-forms'
import { router } from '../helpers/browser'

vi.mock('next/navigation', () => ({ useRouter: () => router }))

const starred = () => [...document.querySelectorAll('.required')].map((e) => e.textContent)

describe('the red star', () => {
  it.each([
    ['signup', <AuthForm key="1" mode="signup" />, ['Name', 'Email', 'Password']],
    ['account', <NameForm key="2" name="Asha" email="a@test.dev" />, ['Name']],
    ['password', <ChangePasswordForm key="3" email="a@test.dev" />, ['Current password', 'New password', 'New password again']],
    ['forgot', <ForgotPasswordForm key="6" />, ['Email']],
    ['reset', <ResetPasswordForm key="7" />, ['New password']],
    ['connection', <NewConnectionForm key="4" />, ['Name', 'AWS region of your servers']],
    ['rename', <RenameForm key="8" id="c-1" name="Shop" />, ['Name']],
    ['new code', <NewCodeForm key="9" id="c-1" />, ['New connection code']],
    ['code', <CodeForm key="5" id="c-1" />, ['Connection code', 'Save logs?']],
  ])('is on every required field: %s', (_name, form, names) => {
    render(form)
    expect(starred()).toEqual(names)
    // Every starred field is really required, and every required field has a star.
    for (const field of document.querySelectorAll<HTMLInputElement>('input:not([hidden]), select, textarea')) {
      const star = (field.closest('fieldset') ?? field.labels![0])!.querySelector('.required')
      expect([field.name, field.required]).toEqual([field.name, star !== null])
    }
  })

  it('is not on the login form', () => {
    render(<AuthForm mode="login" />)
    expect(starred()).toEqual([])
  })
})
