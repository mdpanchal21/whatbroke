import { redirect } from 'next/navigation'
import { AuthForm } from '@/components/auth-form'
import { isLoggedIn } from '@/lib/server-api'

export default async function Page() {
  if (await isLoggedIn()) redirect('/connections')
  return <AuthForm mode="signup" />
}
