import { z } from 'zod'

const email = z.string('Enter your email').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email'))

export const signupBody = z.object({
  email,
  password: z
    .string('Enter a password')
    .min(8, 'Use at least 8 characters for your password')
    .max(200, 'That password is too long'),
})
export const loginBody = z.object({ email, password: z.string('Enter your password').max(200) })

export type Credentials = z.infer<typeof loginBody>
