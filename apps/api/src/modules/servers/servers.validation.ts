import { z } from 'zod'
import type { Before } from '../../aws/log-output.js'
import type { Position } from './log-streams.js'

/** Where the browser stopped reading. Without both values, it gets the newest lines. */
export const positionQuery = z
  .object({
    stream: z.uuid('Invalid position').optional(),
    after: z.coerce.number('Invalid position').int('Invalid position').min(0, 'Invalid position').optional(),
  })
  .transform(({ stream, after }): Position | undefined =>
    stream !== undefined && after !== undefined ? { stream, after } : undefined,
  )

// The same rule as in the AWS command. Kept as text, because inode numbers can be too big for a JS number.
const digits = z.string('Invalid position').regex(/^[1-9]\d{0,17}$/, 'Invalid position')

export const olderQuery: z.ZodType<Before> = z.object({ inode: digits, before: digits })
