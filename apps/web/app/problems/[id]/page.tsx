import Link from 'next/link'
import { Breadcrumbs, Container, PageHeader } from '@/components/layout'
import { LogLine } from '@/components/log-line'
import { AutoRefresh, FixedButton, LocalTime } from '@/components/problem-parts'
import { Status } from '@/components/status'
import { ago } from '@/lib/ago'
import { load } from '@/lib/server-api'
import type { Problem } from '@/lib/types'

export default async function ProblemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { problem: p } = await load<{ problem: Problem & { trace: string } }>(`/problems/${encodeURIComponent(id)}`)
  const server = p.serverName || p.instanceId
  return (
    <>
      <AutoRefresh />
      <Breadcrumbs items={[{ text: 'Problems', href: '/problems' }, { text: 'Details' }]} />
      <PageHeader
        title={p.title}
        description={<Status value={p.fixed ? 'fixed' : p.cameBack ? 'back' : 'open'} />}
        actions={<FixedButton id={p.id} fixed={p.fixed} />}
      />
      {p.cameBack && !p.fixed && <p className="notice">This error happened again after it was marked as fixed.</p>}
      <Container title="Details">
        <dl className="facts">
          <div>
            <dt>Times</dt>
            <dd>{p.count.toLocaleString('en')}</dd>
          </div>
          <div>
            <dt>First seen</dt>
            <dd>
              <LocalTime iso={p.firstSeenAt} />
            </dd>
          </div>
          <div>
            <dt>Last seen</dt>
            <dd>
              <LocalTime iso={p.lastSeenAt} /> ({ago(p.secondsSinceSeen)})
            </dd>
          </div>
          <div>
            <dt>Server</dt>
            <dd>{p.serverId ? <Link href={`/servers/${p.serverId}/saved`}>{server}</Link> : server}</dd>
          </div>
          <div>
            <dt>Connection</dt>
            <dd>
              <Link href={`/connections/${p.connectionId}`}>{p.connectionName}</Link>
            </dd>
          </div>
        </dl>
      </Container>
      <Container title="Log lines of this error">
        <div className="log trace" tabIndex={0} role="region" aria-label="Log lines">
          {p.trace.split('\n').map((text, i) => (
            <LogLine key={i} entry={{ text }} query="" />
          ))}
        </div>
        <p className="muted">
          One example. Times are when WhatBroke read the log, up to about a minute after the error. A problem is deleted when it
          was not seen for 7 days.
        </p>
      </Container>
    </>
  )
}
