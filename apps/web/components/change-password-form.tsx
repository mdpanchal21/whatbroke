'use client'
import { useState } from 'react'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'
import { PasswordField } from './password-field'

export function ChangePasswordForm({ email }: { email: string }) {
  const { busy, error, run } = useAction()
  const [done, setDone] = useState(false)
  return (
    <form
      method="post" // keeps the passwords out of the URL if this is submitted before the page has loaded
      onSubmit={(e) => {
        e.preventDefault()
        const element = e.currentTarget
        const form = new FormData(element)
        setDone(false)
        void run(async () => {
          const newPassword = form.get('newPassword')
          if (newPassword !== form.get('repeat')) throw new Error('The two new passwords are not the same.')
          await send('PUT', '/auth/password', { currentPassword: form.get('currentPassword'), newPassword })
          element.reset()
          setDone(true)
        })
      }}
    >
      {/* Tells password managers which account this is. */}
      <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
      <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" />
      <PasswordField
        label="New password"
        name="newPassword"
        autoComplete="new-password"
        minLength={8}
        maxLength={200}
        hint="At least 8 characters"
      />
      <PasswordField label="New password again" name="repeat" autoComplete="new-password" />
      <p className="muted">Changing your password logs you out on all your other devices.</p>
      {error && <p role="alert">{error}</p>}
      {done && (
        <p className="status online" role="status">
          Your password was changed.
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Please wait…' : 'Change password'}
      </button>
    </form>
  )
}
