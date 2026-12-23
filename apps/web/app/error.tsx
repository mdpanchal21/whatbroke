'use client'

export default function ErrorPage() {
  return (
    <main className="narrow">
      <h1>Something went wrong</h1>
      <p>The page could not be loaded. Please try again in a moment.</p>
      <button onClick={() => window.location.reload()}>Try again</button>
    </main>
  )
}
