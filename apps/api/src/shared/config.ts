import { z } from 'zod'

export const configSchema = z.object({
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
