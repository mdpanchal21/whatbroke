import Link from 'next/link'
import { Container, PageHeader } from '@/components/layout'
import { AutoRefresh } from '@/components/problem-parts'
import { Status } from '@/components/status'
import { ago } from '@/lib/ago'
import { load } from '@/lib/server-api'
import type { Problem } from '@/lib/types'

type Data = { problems: Problem[]; saving: boolean }

export default async function Problems({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const fixed = (await searchParams).show === 'fixed'
  const { problems, saving } = await load<Data>(`/problems?fixed=${fixed}`)
  return (
    <>
      <AutoRefresh />
      <PageHeader title="Problems" description="Errors from your saved logs. The same error on a server is shown once." />
      <nav className="tabs" aria-label="Problems">
        <Link href="/problems" aria-current={fixed ? undefined : 'page'}>
          Open
        </Link>
        <Link href="/problems?show=fixed" aria-current={fixed ? 'page' : undefined}>
          Fixed
        </Link>
      </nav>
      {!saving && (
        <p className="notice">
          Problems are found in saved logs, and saving is off for all your connections. To turn it on, open a{' '}
          <Link href="/connections">connection</Link> and choose Settings.
        </p>
      )}
      {problems.length === 0 ? (
        <Container title={fixed ? 'Nothing marked as fixed' : 'No open problems'}>
          <p>
            {fixed
              ? 'Problems you mark as fixed are listed here. If the error happens again, it goes back to Open.'
              : saving
                ? 'No new errors were found. An error shows up here within about a minute.'
                : 'Nothing is being checked for errors right now.'}
          </p>
        </Container>
      ) : (
        <Container title={fixed ? 'Fixed problems' : 'Open problems'} count={problems.length} table>
          <table>
            <thead>
              <tr>
                <th>Problem</th>
                <th className="wide-only">Server</th>
                <th>Times</th>
                <th className="wide-only">Last seen</th>
                <th className="wide-only">Status</th>
              </tr>
            </thead>
            <tbody>
              {problems.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link href={`/problems/${p.id}`}>{p.title}</Link>
                    <small className="phone-only">
                      {p.serverName || p.instanceId}, {ago(p.secondsSinceSeen)}
                      {p.cameBack && !p.fixed && ', came back'}
                    </small>
                  </td>
                  <td className="wide-only">{p.serverName || p.instanceId}</td>
                  <td>{p.count.toLocaleString('en')}</td>
                  <td className="wide-only">{ago(p.secondsSinceSeen)}</td>
                  <td className="wide-only">
                    <Status value={p.fixed ? 'fixed' : p.cameBack ? 'back' : 'open'} />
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
