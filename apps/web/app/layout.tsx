import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: 'WhatBroke',
  description: 'See your EC2 log files live, without SSH',
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = (await cookies()).get('theme')?.value
  return (
    <html lang="en" data-theme={theme === 'light' || theme === 'dark' ? theme : undefined}>
      <body>
        {children}
        <footer className="footer">WhatBroke is an independent project, not affiliated with Amazon Web Services.</footer>
      </body>
    </html>
  )
}
