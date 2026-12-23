import Link from 'next/link'
import type { ReactNode } from 'react'
import { LogoutButton } from '@/components/actions'
import { load } from '@/lib/server-api'

export default async function Layout({ children }: { children: ReactNode }) {
  const { user } = await load<{ user: { email: string } }>('/auth/me')
  return (
    <>
      <header>
        <Link href="/connections">
          <strong>WhatBroke</strong>
        </Link>
        <span className="email">{user.email}</span>
        <LogoutButton />
      </header>
      <main>{children}</main>
    </>
  )
}
