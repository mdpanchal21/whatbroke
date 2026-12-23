import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'

async function get(path: string) {
  return fetch(`${process.env.API_INTERNAL_URL}${path}`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
}

/** Loads data for a page. Sends visitors who aren't logged in to the login page. */
export async function load<T>(path: string): Promise<T> {
  const res = await get(path)
  if (res.status === 401) redirect('/login')
  if (res.status === 404) notFound()
  if (!res.ok) throw new Error(`API ${path} returned ${res.status}`)
  return res.json()
}

export const isLoggedIn = async () => (await get('/auth/me')).ok
