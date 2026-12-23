import { Container } from '@/components/layout'
import { LogView } from '@/components/log-view'
import { ServerPage } from '@/components/server-page'
import { load } from '@/lib/server-api'
import type { ServerDetails } from '@/lib/types'

export default async function LiveLogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { server } = await load<{ server: ServerDetails }>(`/servers/${encodeURIComponent(id)}`)
  return (
    <ServerPage server={server} view="live">
      <Container title="Live log">
        <LogView serverId={server.id} />
      </Container>
    </ServerPage>
  )
}
