import { z } from 'zod'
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
