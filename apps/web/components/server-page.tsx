import Link from 'next/link'
import type { ReactNode } from 'react'
import type { ServerDetails } from '@/lib/types'
import { Breadcrumbs, PageHeader } from './layout'

/** The top of both pages of a server: its live log and its saved log. */
export function ServerPage({ server, view, children }: { server: ServerDetails; view: 'live' | 'saved'; children: ReactNode }) {
  const { connection } = server
  const name = server.name || server.instanceId
  return (
    <>
      <Breadcrumbs
        items={[
          { text: 'Connections', href: '/connections' },
          { text: connection.name, href: `/connections/${connection.id}` },
          { text: name },
        ]}
      />
      <PageHeader title={name} description={<code>{server.logPath}</code>} />
      {connection.kind === 'demo' && <p className="notice">Sample app on this computer, not AWS.</p>}
      <nav className="tabs" aria-label="Log views">
        <Link href={`/servers/${server.id}`} aria-current={view === 'live' ? 'page' : undefined}>
          Live
        </Link>
        <Link href={`/servers/${server.id}/saved`} aria-current={view === 'saved' ? 'page' : undefined}>
          Saved
        </Link>
      </nav>
      {children}
    </>
  )
}
