import { redirect } from 'next/navigation'
import { ConnectionPage } from '@/components/connection-page'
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
      <Container title="Save logs">
        <SaveLogsSwitch id={c.id} on={c.saveLogs} saved={saved} anyOnline={c.servers.some((s) => s.online)} />
      </Container>
    </ConnectionPage>
  )
}
