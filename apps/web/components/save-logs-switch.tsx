'use client'
import { useRouter } from 'next/navigation'
import { useRef } from 'react'
import { ago } from '@/lib/ago'
import { send } from '@/lib/client-api'
import type { Saved } from '@/lib/types'
import { useAction } from '@/lib/use-action'
import { useAutoRefresh } from '@/lib/use-auto-refresh'

type Props = { id: string; on: boolean; saved: Saved; anyOnline: boolean }

export function SaveLogsSwitch({ id, on, saved, anyOnline }: Props) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const question = useRef<HTMLDialogElement>(null)
  useAutoRefresh(on)

  const progress = !anyOnline
    ? 'No server is online, so there is nothing to read'
    : saved.secondsSinceRead === null
      ? 'Waiting for the first read'
      : `Last read ${ago(saved.secondsSinceRead)}`

  const save = (body: { enabled: true } | { enabled: false; keep: boolean }) => {
    question.current?.close()
    void run(async () => {
      await send('PUT', `/connections/${id}/save-logs`, body)
      router.refresh()
    })
  }
  return (
    <>
      <div className="row">
        <button
          className="switch"
          role="switch"
          aria-checked={on}
          aria-label="Save logs"
          disabled={busy}
          onClick={() => (on ? question.current?.showModal() : save({ enabled: true }))}
        />
        <strong>{on ? 'On' : 'Off'}</strong>
        {saved.lines > 0 && <span className="muted">{saved.lines.toLocaleString('en')} lines saved</span>}
        {on && <span className="muted">{progress}</span>}
      </div>
      {error && <p role="alert">{error}</p>}
      {on &&
        saved.problems.map((p) => (
          <p key={p.instanceId} role="alert">
            Not saving {p.name || p.instanceId}: {p.message} We keep trying.
          </p>
        ))}
      <p>
        {on
          ? 'New log lines are saved all the time, even when nobody has WhatBroke open. Saving pauses if you do not log in for 30 days.'
          : 'Nothing new is saved. Logs are only read from your server while you look at them.'}{' '}
        To see saved lines, open a server&apos;s log and choose Saved. Errors in them are grouped under Problems. They are deleted
        after 7 days, or sooner if a server has more than 20 MB.
      </p>
      <p className="muted">
        We hide what looks like a password, token, key or email before saving, but we can&apos;t catch everything. Saving runs a
        read command on each server in your AWS account about every 30 seconds, and more often while its log is busy.
      </p>
      <dialog ref={question} aria-labelledby="keep-logs">
        <h2 id="keep-logs">Do you want to keep your old logs?</h2>
        <p>Saving stops either way. Logs you keep are still deleted after 7 days. Logs you delete can&apos;t be brought back.</p>
        <div className="row">
          <button onClick={() => question.current?.close()}>Cancel</button>
          <button className="danger" onClick={() => save({ enabled: false, keep: false })}>
            No, delete them
          </button>
          <button className="primary" onClick={() => save({ enabled: false, keep: true })}>
            Yes, keep them
          </button>
        </div>
      </dialog>
    </>
  )
}
