import { Container } from '@/components/layout'
import { SavedLogView } from '@/components/saved-log-view'
import { ServerPage } from '@/components/server-page'
import { load } from '@/lib/server-api'
import type { ServerDetails } from '@/lib/types'

export default async function SavedLogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { server } = await load<{ server: ServerDetails }>(`/servers/${encodeURIComponent(id)}`)
  return (
    <ServerPage server={server} view="saved">
      <Container title="Saved log">
        <SavedLogView serverId={server.id} name={server.name || server.instanceId} connectionId={server.connection.id} />
      </Container>
    </ServerPage>
  )
}
