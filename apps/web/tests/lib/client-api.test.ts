import { describe, expect, it } from 'vitest'
import { send } from '@/lib/client-api'
import { answer, fetchMock } from '../helpers/browser'

describe('calling the API', () => {
  it('returns the answer, or nothing for an empty one', async () => {
    answer(200, { ok: 1 })
    expect(await send('GET', '/x')).toEqual({ ok: 1 })
    answer(204)
    expect(await send('DELETE', '/x')).toBeUndefined()
  })

  it('gives a message people can read for every kind of failure', async () => {
    answer(409, { error: 'This server is offline.' })
    await expect(send('GET', '/x')).rejects.toMatchObject({ status: 409, message: 'This server is offline.' })
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }))
    await expect(send('GET', '/x')).rejects.toMatchObject({ status: 502, message: 'Something went wrong. Please try again.' })
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(send('GET', '/x')).rejects.toThrow('Could not reach the server')
  })
})
