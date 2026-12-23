'use client'
import { PublicPage } from '@/components/layout'

export default function ErrorPage() {
  return (
    <PublicPage>
      <h1>Something went wrong</h1>
      <p>The page could not be loaded. Please try again in a moment.</p>
      <button onClick={() => window.location.reload()}>Try again</button>
    </PublicPage>
  )
}
