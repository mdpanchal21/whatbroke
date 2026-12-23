import Link from 'next/link'
import { PublicPage } from '@/components/layout'

export default function NotFound() {
  return (
    <PublicPage>
      <h1>Page not found</h1>
      <p>
        <Link href="/connections">Go to your connections</Link>
      </p>
    </PublicPage>
  )
}
