import { ChangePasswordForm } from '@/components/change-password-form'
import { Container, PageHeader } from '@/components/layout'
import { NameForm } from '@/components/name-form'
import { load } from '@/lib/server-api'

export default async function AccountSettings() {
  const { user } = await load<{ user: { email: string; name: string } }>('/auth/me')
  return (
    <div className="narrow-content">
      <PageHeader title="Account settings" description="These settings are for your whole account." />
      <Container title="Account">
        <NameForm name={user.name} email={user.email} />
      </Container>
      <Container title="Change password">
        <ChangePasswordForm email={user.email} />
      </Container>
    </div>
  )
}
