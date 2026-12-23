import Link from 'next/link'
import { DemoButton } from '@/components/actions'
import { Container, PageHeader } from '@/components/layout'
import { Status } from '@/components/status'
import { load } from '@/lib/server-api'
import type { Connection } from '@/lib/types'

export default async function Connections() {
  const { connections, demoAvailable } = await load<{ connections: Connection[]; demoAvailable: boolean }>('/connections')
  const showDemo = demoAvailable && !connections.some((c) => c.kind === 'demo')
  return (
    <>
      <PageHeader
        title="Connections"
        description="Each connection reads one log file on the servers you tagged."
        actions={
          <div className="row">
            {showDemo && <DemoButton />}
            <Link className="button primary" href="/connections/new">
              Connect AWS
            </Link>
          </div>
        }
      />
      {connections.length === 0 ? (
        <Container title="No connections yet">
          <p>
            Connect an AWS account to see its servers here.{showDemo && ' No account yet? The demo uses a sample app instead.'}
          </p>
        </Container>
      ) : (
        <Container title="Your connections" count={connections.length} table>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Region</th>
                <th>Servers</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {connections.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/connections/${c.id}`}>{c.name}</Link>
                  </td>
                  <td>{c.kind === 'demo' ? 'Sample data, not AWS' : c.region}</td>
                  <td>{c.servers.length}</td>
                  <td>
                    <Status value={c.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Container>
      )}
    </>
  )
}
