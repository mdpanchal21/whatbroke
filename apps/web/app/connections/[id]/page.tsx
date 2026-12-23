import Link from 'next/link'
import { CodeForm, ConnectionActions, CopyValue } from '@/components/actions'
import { SaveLogsSwitch } from '@/components/save-logs-switch'
import { Breadcrumbs, Container, PageHeader } from '@/components/layout'
import { Status } from '@/components/status'
import { load } from '@/lib/server-api'
import type { Connection, Saved } from '@/lib/types'

type Data = { connection: Connection; principalArn: string; saved: Saved }

export default async function ConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { connection: c, principalArn, saved } = await load<Data>(`/connections/${encodeURIComponent(id)}`)
  const demo = c.kind === 'demo'
  return (
    <>
      <Breadcrumbs items={[{ text: 'Connections', href: '/connections' }, { text: c.name }]} />
      <PageHeader
        title={c.name}
        description={<Status value={c.status} />}
        actions={<ConnectionActions id={c.id} demo={demo} canRefresh={c.status !== 'pending'} />}
      />
      {demo && <p className="notice">This is a sample app running on this computer. It is not connected to AWS.</p>}
      {c.status === 'pending' ? (
        <Setup connection={c} principalArn={principalArn} />
      ) : (
        <>
          <Servers connection={c} />
          <Container title="Save logs">
            <SaveLogsSwitch id={c.id} on={c.saveLogs} saved={saved} anyOnline={c.servers.some((s) => s.online)} />
          </Container>
        </>
      )}
    </>
  )
}

function Setup({ connection: c, principalArn }: { connection: Connection; principalArn: string }) {
  if (!principalArn) {
    return (
      <p className="notice">
        WhatBroke has no AWS identity yet, so real accounts can&apos;t be connected. Set <code>WHATBROKE_PRINCIPAL_ARN</code> in
        the <code>.env</code> file, then restart the app.
      </p>
    )
  }
  return (
    <>
      <Container title="Step 1: Tag your server">
        <p>
          In EC2, add the tag <code>WhatBroke</code> with the value <code>true</code> to each server you want to see. The
          server&apos;s own IAM role also needs the AWS policy <code>AmazonSSMManagedInstanceCore</code>.
        </p>
      </Container>
      <Container title="Step 2: Create the read-only access">
        <p>
          Download both files. The <strong>setup guide</strong> explains every step and has your values filled in. The{' '}
          <strong>AWS template</strong> is the file you upload to AWS.
        </p>
        <div className="row">
          <a className="button" href={`/api/connections/${c.id}/setup-guide.pdf`}>
            Download setup guide (PDF)
          </a>
          <a className="button" href="/api/connect-template.json">
            Download AWS template (JSON)
          </a>
        </div>
        <p>
          Then{' '}
          <a
            href={`https://${c.region}.console.aws.amazon.com/cloudformation/home?region=${c.region}#/stacks/create`}
            target="_blank"
            rel="noreferrer"
          >
            open CloudFormation
          </a>{' '}
          and upload the template. Enter the full path of your log file and these two values:
        </p>
        <CopyValue label="ExternalId" value={c.externalId} />
        <CopyValue label="WhatBrokePrincipalArn" value={principalArn} />
      </Container>
      <Container title="Step 3: Paste the connection code">
        <p>
          When the stack says CREATE_COMPLETE, open its Outputs tab and copy <code>ConnectionCode</code>. It contains no secret.
        </p>
        <CodeForm id={c.id} />
      </Container>
    </>
  )
}

function Servers({ connection: c }: { connection: Connection }) {
  return (
    <>
      <p>
        Log file: <code>{c.logPath}</code>
      </p>
      {c.servers.length === 0 ? (
        <p className="notice">
          Connected, but no servers were found. Add the tag <code>WhatBroke</code> = <code>true</code> to a server in {c.region},
          wait a few minutes, then check again.
        </p>
      ) : (
        <Container title="Servers" count={c.servers.length} table>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th className="wide-only">Instance ID</th>
                <th>Status</th>
                <th>
                  <span className="hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {c.servers.map((s) => (
                <tr key={s.id}>
                  <td>{s.name || s.instanceId}</td>
                  <td className="wide-only">
                    <code>{s.instanceId}</code>
                  </td>
                  <td>
                    <Status value={s.online ? 'online' : 'offline'} />
                  </td>
                  <td className="actions">
                    <Link className="button" href={`/servers/${s.id}`} aria-label={`View log of ${s.name || s.instanceId}`}>
                      View log
                    </Link>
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
