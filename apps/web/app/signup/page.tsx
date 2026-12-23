import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { PublicPage } from '@/components/layout'
import { isLoggedIn } from '@/lib/server-api'

export default async function Page() {
  if (await isLoggedIn()) redirect('/connections')
  return (
    <PublicPage>
      <AuthForm mode="signup" />
    </PublicPage>
  )
}
