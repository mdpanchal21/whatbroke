import { z } from 'zod'

/** Which saved lines to show. `before` is the oldest line already on screen. */
export const savedLogQuery = z.object({
  search: z
    .string('Invalid search')
    .trim()
    .max(200, 'That search is too long')
    .refine((s) => !s.includes('\0'), 'Invalid search') // PostgreSQL can't store or compare this character
    .optional(),
  hours: z.coerce.number('Invalid time').int('Invalid time').min(1, 'Invalid time').max(168, 'Invalid time').optional(),
  before: z.coerce.number('Invalid position').int('Invalid position').min(1, 'Invalid position').optional(),
})
export type SavedLogQuery = z.infer<typeof savedLogQuery>
