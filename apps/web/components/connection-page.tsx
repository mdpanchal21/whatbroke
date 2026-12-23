import Link from 'next/link'
import type { ReactNode } from 'react'
import type { Connection } from '@/lib/types'
import { CheckServersButton } from './actions'
import { RemoveConnection } from './connection-settings'
import { Breadcrumbs, PageHeader } from './layout'
import { Status } from './status'

type Props = { connection: Connection; view: 'servers' | 'settings'; children: ReactNode }

/** The top of both pages of a connection: its servers (or the setup steps) and its settings. */
export function ConnectionPage({ connection: c, view, children }: Props) {
  const demo = c.kind === 'demo'
  const pending = c.status === 'pending'
  return (
    <>
      <Breadcrumbs items={[{ text: 'Connections', href: '/connections' }, { text: c.name }]} />
      <PageHeader
        title={c.name}
        description={<Status value={c.status} />}
        // An unfinished connection has no Settings tab, so it can be removed here.
        actions={pending ? <RemoveConnection id={c.id} demo={demo} /> : <CheckServersButton id={c.id} />}
      />
      {demo && <p className="notice">This is a sample app running on this computer. It is not connected to AWS.</p>}
      {!pending && (
        <nav className="tabs" aria-label="Connection">
          <Link href={`/connections/${c.id}`} aria-current={view === 'servers' ? 'page' : undefined}>
            Servers
          </Link>
          <Link href={`/connections/${c.id}/settings`} aria-current={view === 'settings' ? 'page' : undefined}>
            Settings
          </Link>
        </nav>
      )}
      {children}
    </>
  )
}
