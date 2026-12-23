import { Breadcrumbs, Container, PageHeader } from '@/components/layout'
import { LogView } from '@/components/log-view'
import { load } from '@/lib/server-api'
import type { ServerDetails } from '@/lib/types'

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { server } = await load<{ server: ServerDetails }>(`/servers/${encodeURIComponent(id)}`)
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
      <Container title="Live log">
        <LogView serverId={server.id} />
      </Container>
    </>
  )
}
