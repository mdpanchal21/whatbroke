import type { ReactNode } from 'react'
import { AccountMenu } from '@/components/account-menu'
import { TopBar } from '@/components/layout'
import { MainMenu } from '@/components/main-menu'
import { load } from '@/lib/server-api'

export default async function Layout({ children }: { children: ReactNode }) {
  // Also sends visitors who aren't logged in to the login page.
  const { user } = await load<{ user: { name: string } }>('/auth/me')
  return (
    <>
      <TopBar>
        <MainMenu />
        <AccountMenu name={user.name} />
      </TopBar>
      <main>{children}</main>
    </>
  )
}
