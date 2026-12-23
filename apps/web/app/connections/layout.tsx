import type { ReactNode } from 'react'
import { LogoutButton } from '@/components/actions'
import { TopBar } from '@/components/layout'
import { load } from '@/lib/server-api'

export default async function Layout({ children }: { children: ReactNode }) {
  const { user } = await load<{ user: { email: string } }>('/auth/me')
  return (
    <>
      <TopBar>
        <span className="email">{user.email}</span>
        <LogoutButton />
      </TopBar>
      <main>{children}</main>
    </>
  )
}
