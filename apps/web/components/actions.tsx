'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { send } from '@/lib/client-api'
import type { Connection } from '@/lib/types'
import { useAction } from '@/lib/use-action'

export function LogoutButton() {
  const router = useRouter()
  const { busy, run } = useAction()
  return (
    <button
      disabled={busy}
      onClick={() =>
        run(async () => {
          await send('POST', '/auth/logout')
          router.replace('/login')
          router.refresh()
        })
      }
    >
      Log out
    </button>
  )
}

export function DemoButton() {
  const router = useRouter()
  const { busy, error, run } = useAction()
  return (
    <>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            const { connection } = await send<{ connection: Connection }>('POST', '/connections/demo')
            router.push(`/connections/${connection.id}`)
          })
        }
      >
        {busy ? 'Opening…' : 'Try the demo'}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}

const REGIONS = [
  ['ap-south-1', 'Mumbai'],
  ['ap-south-2', 'Hyderabad'],
  ['ap-southeast-1', 'Singapore'],
  ['ap-southeast-2', 'Sydney'],
  ['ap-northeast-1', 'Tokyo'],
  ['eu-central-1', 'Frankfurt'],
  ['eu-west-1', 'Ireland'],
  ['eu-west-2', 'London'],
  ['us-east-1', 'N. Virginia'],
  ['us-east-2', 'Ohio'],
  ['us-west-2', 'Oregon'],
  ['ca-central-1', 'Canada'],
  ['sa-east-1', 'São Paulo'],
]

export function NewConnectionForm() {
  const router = useRouter()
  const { busy, error, run } = useAction()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        void run(async () => {
          const { connection } = await send<{ connection: Connection }>('POST', '/connections', {
            name: form.get('name'),
            region: form.get('region'),
          })
          router.push(`/connections/${connection.id}`)
        })
      }}
    >
      <label>
        <span className="required">Name</span>
        <input name="name" placeholder="Production" maxLength={100} required />
      </label>
      <label>
        <span className="required">AWS region of your servers</span>
        <select name="region" required>
          {REGIONS.map(([id, city]) => (
            <option key={id} value={id}>
              {city} ({id})
            </option>
          ))}
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Please wait…' : 'Continue'}
      </button>
    </form>
  )
}

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="copy">
      <span>{label}</span>
      <code>{value}</code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

export function CodeForm({ id }: { id: string }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        void run(async () => {
          await send('POST', `/connections/${id}/connect`, {
            code: form.get('code'),
            saveLogs: form.get('saveLogs') === 'yes',
          })
          router.refresh()
        })
      }}
    >
      <label>
        <span className="required">Connection code</span>
        <textarea name="code" rows={3} placeholder="whatbroke1|…" spellCheck={false} required />
      </label>
      <fieldset>
        <legend className="required">Save logs?</legend>
        <label className="choice">
          <input type="radio" name="saveLogs" value="yes" required />
          <span>
            Yes, save new log lines for 7 days
            <small>
              Look back at what happened, even if nobody was watching, and see errors grouped under Problems. We read each server
              about every 30 seconds, and hide what looks like a password, token, key or email before saving. That can&apos;t
              catch everything.
            </small>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="saveLogs" value="no" required />
          <span>
            No, only show the live log
            <small>Log lines are never stored in our database. We read your server only while you look at its log.</small>
          </span>
        </label>
        <small>You can change this at any time in the connection&apos;s settings.</small>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? 'Checking with AWS…' : 'Test and connect'}
      </button>
    </form>
  )
}

export function ConnectionActions({ id, demo, canRefresh }: { id: string; demo: boolean; canRefresh: boolean }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const warning = demo
    ? 'Remove the demo?'
    : 'Remove this connection and its saved logs? Also delete the stack in AWS CloudFormation to fully remove access.'
  return (
    <>
      <div className="row">
        {canRefresh && (
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                try {
                  await send('POST', `/connections/${id}/refresh`)
                } finally {
                  router.refresh() // also shows a failed status
                }
              })
            }
          >
            {busy ? 'Checking…' : 'Check servers again'}
          </button>
        )}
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
          Remove
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
