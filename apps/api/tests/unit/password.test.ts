import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../../src/modules/auth/password.js'

describe('passwords', () => {
  it('accepts only the right password, and never makes the same hash twice', async () => {
    const [a, b] = await Promise.all([hashPassword('correct horse'), hashPassword('correct horse')])
    expect(a).not.toBe(b)
    expect(await verifyPassword('correct horse', a)).toBe(true)
    expect(await verifyPassword('Correct horse', a)).toBe(false)
  })

  it('accepts the same letters typed on different keyboards', async () => {
    // "é" can be one character, or "e" followed by an accent.
    expect(await verifyPassword('cafe\u0301 latte', await hashPassword('caf\u00e9 latte'))).toBe(true)
  })

  it('refuses a stored value it does not understand', async () => {
    for (const stored of ['', 'plain text', 'bcrypt$1$2$3$c2FsdA==$a2V5', 'scrypt$32768$8$3$$']) {
      expect(await verifyPassword('x', stored), stored).toBe(false)
    }
  })
})
