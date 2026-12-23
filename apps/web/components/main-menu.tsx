'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const ITEMS = [
  { text: 'Connections', href: '/connections', also: '/servers' },
  { text: 'Problems', href: '/problems' },
]

/** The pages every logged-in user can go to, in the top bar. */
export function MainMenu() {
  const path = usePathname()
  return (
    <nav aria-label="Main menu">
      {ITEMS.map(({ text, href, also }) => {
        const here = path.startsWith(href) || (also !== undefined && path.startsWith(also))
        return (
          <Link key={href} href={href} aria-current={here ? 'page' : undefined}>
            {text}
          </Link>
        )
      })}
    </nav>
  )
}
