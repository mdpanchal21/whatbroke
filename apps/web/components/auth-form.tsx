'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'
import { PasswordField } from './password-field'

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const signup = mode === 'signup'

  return (
    <>
      <h1 className="form-title">{signup ? 'Create your account' : 'Log in'}</h1>
      <form
        // POST keeps the password out of the URL if this is submitted before the page has loaded.
        method="post"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          void run(async () => {
            await send('POST', `/auth/${mode}`, Object.fromEntries(form))
            router.replace('/connections')
            router.refresh()
          })
        }}
      >
        {signup && (
          <label>
            <span className="required">Name</span>
            <input name="name" autoComplete="name" maxLength={50} required />
          </label>
        )}
        <label>
          <span className={signup ? 'required' : undefined}>Email</span>
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <PasswordField
          label="Password"
          name="password"
          star={signup}
          autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={signup ? 8 : undefined}
          maxLength={200}
          hint={signup ? 'At least 8 characters' : undefined}
        />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
        </button>
      </form>
      {!signup && (
        <p>
          <Link href="/forgot-password">Forgot password?</Link>
        </p>
      )}
      <p>
        {signup ? 'Already have an account? ' : 'New here? '}
        <Link href={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Create an account'}</Link>
      </p>
    </>
  )
}
