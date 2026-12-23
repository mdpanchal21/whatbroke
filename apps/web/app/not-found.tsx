import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="narrow">
      <h1>Page not found</h1>
      <p>
        <Link href="/connections">Go to your connections</Link>
      </p>
    </main>
  )
}
