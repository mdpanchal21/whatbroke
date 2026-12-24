import { redirect } from 'next/navigation'
import { ConnectionPage } from '@/components/connection-page'
import { NewCodeForm, RemoveConnection, RenameForm } from '@/components/connection-settings'
import { Container } from '@/components/layout'
import { SaveLogsSwitch } from '@/components/save-logs-switch'
import { load } from '@/lib/server-api'
import type { ConnectionData } from '@/lib/types'

export default async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { connection: c, saved } = await load<ConnectionData>(`/connections/${encodeURIComponent(id)}`)
  if (c.status === 'pending') redirect(`/connections/${c.id}`) // the setup page asks about saving logs itself
  return (
    <ConnectionPage connection={c} view="settings">
      <Container title="Name">
        <RenameForm id={c.id} name={c.name} />
      </Container>
      <Container title="Save logs">
        <SaveLogsSwitch id={c.id} on={c.saveLogs} saved={saved} anyOnline={c.servers.some((s) => s.online)} />
      </Container>
      {c.kind === 'aws' && (
        <Container title="Log file">
          <p>
            Now reading: <code>{c.logPath}</code>
          </p>
          <p>
            To read another file, update your stack in AWS. Do the same, without changing <code>LogPath</code>, if WhatBroke says
            that your read command is too old. Your saved logs stay.
          </p>
          <ol>
            <li>
              Download the newest <a href="/api/connect-template.json">AWS template (JSON)</a>.
            </li>
            <li>
              Open{' '}
              <a
                href={`https://${c.region}.console.aws.amazon.com/cloudformation/home?region=${c.region}#/stacks`}
                target="_blank"
                rel="noreferrer"
              >
                CloudFormation
              </a>
              , select your WhatBroke stack and choose <strong>Update</strong>.
            </li>
            <li>
              Replace the template with the file you downloaded. Change <code>LogPath</code> only to read another file, and keep
              the other values.
            </li>
            <li>
              When the stack says UPDATE_COMPLETE, open its Outputs tab and copy the new <code>ConnectionCode</code>.
            </li>
          </ol>
          <NewCodeForm id={c.id} />
        </Container>
      )}
      <Container title="Remove connection">
        <p>
          {c.kind === 'demo'
            ? 'This also deletes its saved logs and problems. You can open the demo again later.'
            : 'This also deletes its saved logs and problems. To fully remove access, delete the stack in AWS too.'}
        </p>
        <RemoveConnection id={c.id} demo={c.kind === 'demo'} />
      </Container>
    </ConnectionPage>
  )
}
