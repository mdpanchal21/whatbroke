import { z } from 'zod'

const email = z.string('Enter your email').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email'))

const name = z
  .string('Enter your name')
  .trim()
  .min(1, 'Enter your name')
  .max(50, 'Use at most 50 characters for your name')
  .regex(/^\P{Cc}*$/u, 'Your name contains characters that are not allowed')

const newPassword = z
  .string('Enter a password')
  .min(8, 'Use at least 8 characters for your password')
  .max(200, 'That password is too long')
  .regex(/\S/, "Your password can't be only spaces")

export const signupBody = z.object({ name, email, password: newPassword })
export const loginBody = z.object({ email, password: z.string('Enter your password').max(200) })
export const changeNameBody = z.object({ name })
export const changePasswordBody = z.object({
  currentPassword: z.string('Enter your current password').max(200, 'Your current password is wrong'),
  newPassword,
})

export const forgotPasswordBody = z.object({ email })
export const resetPasswordBody = z.object({
  token: z
    .string('Open the link from the email again')
    .min(1, 'Open the link from the email again')
    .max(200, 'Open the link from the email again'),
  newPassword,
})

export type NewAccount = z.infer<typeof signupBody>
export type Credentials = z.infer<typeof loginBody>
export type PasswordReset = z.infer<typeof resetPasswordBody>
export type PasswordChange = z.infer<typeof changePasswordBody>
