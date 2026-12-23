'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'

/** Changes the name in the top bar. The email can't be changed. The name is empty for accounts made before signup asked for a name. */
export function NameForm({ name, email }: { name: string; email: string }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const [done, setDone] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        setDone(false)
        void run(async () => {
          await send('PUT', '/auth/name', { name: form.get('name') })
          setDone(true)
          router.refresh()
        })
      }}
    >
      <div className="side-by-side">
        <label>
          <span className="required">Name</span>
          <input name="name" autoComplete="name" defaultValue={name} maxLength={50} required />
        </label>
        <label>
          Email
          <input type="email" value={email} disabled />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {done && (
        <p className="status online" role="status">
          Your name was saved.
        </p>
      )}
      <button disabled={busy}>{busy ? 'Please wait…' : 'Save name'}</button>
    </form>
  )
}
