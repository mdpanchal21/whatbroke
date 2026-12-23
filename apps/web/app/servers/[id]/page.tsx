import Link from 'next/link'
import { LogView } from '@/components/log-view'
import { load } from '@/lib/server-api'
import type { ServerDetails } from '@/lib/types'

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { server } = await load<{ server: ServerDetails }>(`/servers/${encodeURIComponent(id)}`)
  const { connection } = server
  return (
    <>
      <p>
        <Link href={`/connections/${connection.id}`}>← {connection.name}</Link>
      </p>
      <h1>{server.name || server.instanceId}</h1>
      {connection.kind === 'demo' && <p className="notice">Sample app on this computer, not AWS.</p>}
      <p>
        Log file: <code>{server.logPath}</code>
      </p>
      <LogView serverId={server.id} />
    </>
  )
}
