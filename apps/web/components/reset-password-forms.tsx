'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'
import { PasswordField } from './password-field'

export function ForgotPasswordForm() {
  const { busy, error, run } = useAction()
  const [sentTo, setSentTo] = useState('')
  if (sentTo) {
    return (
      <>
        <h1 className="form-title">Check your email</h1>
        <p role="status">
          If <strong>{sentTo}</strong> has an account, we sent it a link to choose a new password. The link works for 30 minutes.
        </p>
        <p>No email? Look in your spam folder.</p>
        <p>
          <Link href="/login">Back to log in</Link>
        </p>
      </>
    )
  }
  return (
    <>
      <h1 className="form-title">Forgot your password?</h1>
      <p>Enter your email and we&apos;ll send you a link to choose a new one.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const email = String(new FormData(e.currentTarget).get('email'))
          void run(async () => {
            await send('POST', '/auth/forgot-password', { email })
            setSentTo(email)
          })
        }}
      >
        <label>
          <span className="required">Email</span>
          <input name="email" type="email" autoComplete="email" required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : 'Send link'}
        </button>
      </form>
      <p>
        <Link href="/login">Back to log in</Link>
      </p>
    </>
  )
}

export function ResetPasswordForm() {
  const router = useRouter()
  const { busy, error, run } = useAction()
  return (
    <>
      <h1 className="form-title">Choose a new password</h1>
      <form
        method="post" // keeps the password out of the URL if this is submitted before the page has loaded
        onSubmit={(e) => {
          e.preventDefault()
          const newPassword = new FormData(e.currentTarget).get('newPassword')
          void run(async () => {
            // The link in the email ends with #token.
            await send('POST', '/auth/reset-password', { token: window.location.hash.slice(1), newPassword })
            router.replace('/connections')
            router.refresh()
          })
        }}
      >
        <PasswordField
          label="New password"
          name="newPassword"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          hint="At least 8 characters"
        />
        <p className="muted">This logs you out on all your other devices.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : 'Save password'}
        </button>
      </form>
      <p>
        <Link href="/forgot-password">Ask for a new link</Link>
      </p>
    </>
  )
}
