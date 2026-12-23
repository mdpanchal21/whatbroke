'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { send } from '@/lib/client-api'
import type { Connection } from '@/lib/types'
import { useAction } from '@/lib/use-action'

export function RenameForm({ id, name }: { id: string; name: string }) {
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
          await send('PUT', `/connections/${id}/name`, { name: form.get('name') })
          setDone(true)
          router.refresh()
        })
      }}
    >
      <label>
        <span className="required">Name</span>
        <input name="name" defaultValue={name} maxLength={100} autoComplete="off" required />
      </label>
      {error && <p role="alert">{error}</p>}
      {done && (
        <p className="status online" role="status">
          The name was saved.
        </p>
      )}
      <button disabled={busy}>{busy ? 'Please wait…' : 'Save name'}</button>
    </form>
  )
}

/** Changes the log file. The path is fixed in the user's AWS account, so it changes there first and gives a new code. */
export function NewCodeForm({ id }: { id: string }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const [path, setPath] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const element = e.currentTarget
        const code = new FormData(element).get('code')
        setPath('')
        void run(async () => {
          const { connection } = await send<{ connection: Connection }>('POST', `/connections/${id}/connect`, { code })
          element.reset()
          setPath(connection.logPath ?? '')
          router.refresh()
        })
      }}
    >
      <label>
        <span className="required">New connection code</span>
        <textarea name="code" rows={3} placeholder="whatbroke1|…" spellCheck={false} required />
      </label>
      {error && <p role="alert">{error}</p>}
      {path && (
        <p className="status online" role="status">
          The code works. WhatBroke now reads {path}.
        </p>
      )}
      <button disabled={busy}>{busy ? 'Checking with AWS…' : 'Test and save'}</button>
    </form>
  )
}

export function RemoveConnection({ id, demo }: { id: string; demo: boolean }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const warning = demo
    ? 'Remove the demo?'
    : 'Remove this connection, its saved logs and its problems? Also delete the stack in AWS CloudFormation to fully remove access.'
  return (
    <>
      <button
        className="danger"
        disabled={busy}
        onClick={() => {
          if (!window.confirm(warning)) return
          void run(async () => {
            await send('DELETE', `/connections/${id}`)
            router.replace('/connections')
            router.refresh()
          })
        }}
      >
        Remove connection
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
