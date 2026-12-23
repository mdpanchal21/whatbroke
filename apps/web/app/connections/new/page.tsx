import { NewConnectionForm } from '@/components/actions'
import { Breadcrumbs, Container, PageHeader } from '@/components/layout'

export default function NewConnection() {
  return (
    <div className="narrow-content">
      <Breadcrumbs items={[{ text: 'Connections', href: '/connections' }, { text: 'Connect AWS' }]} />
      <PageHeader title="Connect AWS" description="The next page shows the steps to do in AWS." />
      <Container title="Connection details">
        <NewConnectionForm />
      </Container>
    </div>
  )
}
