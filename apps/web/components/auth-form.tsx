'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const signup = mode === 'signup'

  return (
    <main className="narrow">
      <h1>{signup ? 'Create your account' : 'Log in'}</h1>
      <form
        // POST keeps the password out of the URL if this is submitted before the page has loaded.
        method="post"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          void run(async () => {
            await send('POST', `/auth/${mode}`, { email: form.get('email'), password: form.get('password') })
            router.replace('/connections')
            router.refresh()
          })
        }}
      >
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            minLength={signup ? 8 : undefined}
            required
          />
          {signup && <small>At least 8 characters</small>}
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? 'Please wait…' : signup ? 'Create account' : 'Log in'}
        </button>
      </form>
      <p>
        {signup ? 'Already have an account? ' : 'New here? '}
        <Link href={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Create an account'}</Link>
      </p>
    </main>
  )
}
