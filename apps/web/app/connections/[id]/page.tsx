import Link from 'next/link'
import { CodeForm, ConnectionActions, CopyValue } from '@/components/actions'
import { Status } from '@/components/status'
import { load } from '@/lib/server-api'
import type { Connection } from '@/lib/types'

type Data = { connection: Connection; principalArn: string }

export default async function ConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { connection: c, principalArn } = await load<Data>(`/connections/${encodeURIComponent(id)}`)
  const demo = c.kind === 'demo'
  return (
    <>
      <h1>
        {c.name} <Status value={c.status} />
      </h1>
      {demo && <p className="notice">This is a sample app running on this computer. It is not connected to AWS.</p>}
      {c.status === 'pending' ? <Setup connection={c} principalArn={principalArn} /> : <Servers connection={c} />}
      <ConnectionActions id={c.id} demo={demo} canRefresh={c.status !== 'pending'} />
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
    <ol className="steps">
      <li>
        <h2>Tag your server</h2>
        <p>
          In EC2, add the tag <code>WhatBroke</code> with the value <code>true</code> to each server you want to see. The
          server&apos;s own IAM role also needs the AWS policy <code>AmazonSSMManagedInstanceCore</code>.
        </p>
      </li>
      <li>
        <h2>Create the read-only access</h2>
        <p>
          Download both files. The <strong>setup guide</strong> explains every step and has your values filled in. The{' '}
          <strong>AWS template</strong> is the file you upload to AWS.
        </p>
        <div className="row">
          <a className="button primary" href={`/api/connections/${c.id}/setup-guide.pdf`}>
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
      </li>
      <li>
        <h2>Paste the connection code</h2>
        <p>
          When the stack says CREATE_COMPLETE, open its Outputs tab and copy <code>ConnectionCode</code>. It contains no secret.
        </p>
        <CodeForm id={c.id} />
      </li>
    </ol>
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
        <ul className="list">
          {c.servers.map((s) => (
            <li key={s.id}>
              <span>{s.name || s.instanceId}</span>
              <code className="muted">{s.instanceId}</code>
              <Status value={s.online ? 'online' : 'offline'} />
              <Link className="button" href={`/servers/${s.id}`} aria-label={`View log of ${s.name || s.instanceId}`}>
                View log
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
