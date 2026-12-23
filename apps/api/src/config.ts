import { z } from 'zod'

export const configSchema = z.object({
  PORT: z.coerce.number().int().default(4100),
  DATABASE_URL: z.string().min(1),
  COOKIE_SECURE: z.stringbool().default(false),
  // The IAM role or user this app runs as. Empty until an AWS account is set up.
  WHATBROKE_PRINCIPAL_ARN: z
    .string()
    .regex(/^(arn:aws[a-z-]*:iam::\d{12}:(role|user)\/.+)?$/)
    .default(''),
  DEMO_MODE: z.stringbool().default(false),
  DEMO_LOG_FILE: z.string().default(''),
})

export const config = configSchema.parse(process.env)
