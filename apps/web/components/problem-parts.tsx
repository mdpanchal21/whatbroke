'use client'
import { useRouter } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import { send } from '@/lib/client-api'
import { useAction } from '@/lib/use-action'
import { useAutoRefresh } from '@/lib/use-auto-refresh'

export function FixedButton({ id, fixed }: { id: string; fixed: boolean }) {
  const router = useRouter()
  const { busy, error, run } = useAction()
  return (
    <div>
      <button
        className={fixed ? undefined : 'primary'}
        disabled={busy}
        onClick={() =>
          run(async () => {
            await send('PUT', `/problems/${id}/fixed`, { fixed: !fixed })
            router.refresh()
          })
        }
      >
        {fixed ? 'Open again' : 'Mark as fixed'}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function AutoRefresh() {
  useAutoRefresh(true)
  return null
}

const never = () => () => {}

/** A time in the user's own time zone. The server doesn't know it, so the first version is in UTC. */
export function LocalTime({ iso }: { iso: string }) {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
  const text = new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(!inBrowser && { timeZone: 'UTC' }),
  })
  return <time dateTime={iso}>{inBrowser ? text : `${text} UTC`}</time>
}
