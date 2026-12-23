import { z } from 'zod'

export const configSchema = z
  .object({
    PORT: z.coerce.number('must be a number').int('must be a whole number').default(4100),
    DATABASE_URL: z.string('is missing').min(1, 'is missing'),
    COOKIE_SECURE: z.stringbool('must be true or false').default(false),
    // The IAM role or user this app runs as. Empty until an AWS account is set up.
    WHATBROKE_PRINCIPAL_ARN: z
      .string()
      .regex(
        /^(arn:aws[a-z-]*:iam::\d{12}:(role|user)\/.+)?$/,
        'must look like arn:aws:iam::123456789012:user/whatbroke-app, or be empty',
      )
      .default(''),
    DEMO_MODE: z.stringbool('must be true or false').default(false),
    DEMO_LOG_FILE: z.string().default(''),
    // Where users open the website. Links in emails start with it.
    APP_URL: z
      .url({ protocol: /^https?$/, error: 'must look like https://whatbroke.example.com' })
      .default('http://localhost:3100')
      .transform((url) => url.replace(/\/+$/, '')),
    // The email account that sends "Forgot password" emails. Without a host, no emails are sent.
    SMTP_HOST: z.string().trim().default(''),
    SMTP_PORT: z.coerce.number('must be a number').int('must be a whole number').default(587),
    SMTP_USER: z.string().trim().default(''),
    SMTP_PASSWORD: z.string().default(''),
    MAIL_FROM: z.string().trim().default(''),
  })
  .superRefine((c, ctx) => {
    if (!c.SMTP_HOST) return
    for (const key of ['SMTP_USER', 'SMTP_PASSWORD'] as const) {
      if (!c[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'is missing, but SMTP_HOST is set' })
    }
    if (!c.MAIL_FROM && !c.SMTP_USER.includes('@')) {
      ctx.addIssue({ code: 'custom', path: ['MAIL_FROM'], message: 'is missing, because SMTP_USER is not an email address' })
    }
  })

/** Says which settings are wrong in plain words. Never repeats a value, because it could be a secret. */
export const describeProblems = (error: z.ZodError) =>
  [
    'WhatBroke cannot start, because these settings are wrong:',
    ...error.issues.map((i) => `  ${i.path.join('.')} ${i.message}`),
    'Fix them in your .env file, then run: docker compose up -d',
  ].join('\n')

function loadConfig() {
  const result = configSchema.safeParse(process.env)
  if (result.success) return result.data
  console.error(describeProblems(result.error))
  process.exit(1)
}

export const config = loadConfig()
