'use client'
import { useRouter } from 'next/navigation'
import { useRef } from 'react'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'

export function SaveLogsSwitch({ id, on, savedLines }: { id: string; on: boolean; savedLines: number }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  const question = useRef<HTMLDialogElement>(null)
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
        {savedLines > 0 && <span className="muted">{savedLines.toLocaleString('en')} lines saved</span>}
      </div>
      {error && <p role="alert">{error}</p>}
      <p>
        {on
          ? 'New log lines are saved while a log page is open.'
          : 'Nothing new is saved. Logs are only read from your server while you look at them.'}{' '}
        Saved lines are deleted after 7 days, or sooner if a server has more than 20 MB.
      </p>
      <p className="muted">
        We hide what looks like a password, token, key or email before saving, but we can&apos;t catch everything. Saving also
        runs extra read commands in your AWS account.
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
