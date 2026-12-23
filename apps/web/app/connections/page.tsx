import Link from 'next/link'
import { DemoButton } from '@/components/actions'
import { Status } from '@/components/status'
import { load } from '@/lib/server-api'
import type { Connection } from '@/lib/types'

export default async function Connections() {
  const { connections, demoAvailable } = await load<{ connections: Connection[]; demoAvailable: boolean }>('/connections')
  const showDemo = demoAvailable && !connections.some((c) => c.kind === 'demo')
  return (
    <>
      <h1>Connections</h1>
      {connections.length === 0 && (
        <p>Connect an AWS account to see its servers here.{showDemo && ' No account yet? The demo uses a sample app instead.'}</p>
      )}
      <ul className="list">
        {connections.map((c) => (
          <li key={c.id}>
            <Link href={`/connections/${c.id}`}>{c.name}</Link>
            <span className="muted">
              {c.kind === 'demo' ? 'Sample data, not AWS' : c.region} · {c.servers.length}{' '}
              {c.servers.length === 1 ? 'server' : 'servers'}
            </span>
            <Status value={c.status} />
          </li>
        ))}
      </ul>
      <div className="row">
        <Link className="button primary" href="/connections/new">
          Connect AWS
        </Link>
        {showDemo && <DemoButton />}
      </div>
    </>
  )
}
