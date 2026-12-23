import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

/** Pretend page navigation. Each test file also needs vi.mock('next/navigation'), as in auth-form.test.tsx. */
export const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }
export const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

export const answer = (status: number, body?: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(body === undefined ? null : JSON.stringify(body), { status }))

/** The last request sent to the API: method, address and body. */
export const lastRequest = () => {
  const [url, init] = fetchMock.mock.lastCall!
  return [init?.method, url, init?.body ? JSON.parse(init.body as string) : undefined]
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  Object.values(router).forEach((f) => f.mockReset())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
