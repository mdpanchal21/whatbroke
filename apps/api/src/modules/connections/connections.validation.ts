import { z } from 'zod'
import { REGION } from './connection-code.js'

const name = z.string('Enter a name').trim().min(1, 'Enter a name').max(100, 'That name is too long')

export const renameBody = z.object({ name })
export const createConnectionBody = z.object({
  name,
  region: z.string('Choose a region').regex(REGION, 'Choose a valid region'),
})
export const connectBody = z.object({
  code: z.string('Paste the connection code').max(2000, 'That connection code is too long'),
  saveLogs: z.boolean('Choose whether to save logs').optional(), // without an answer nothing changes, and it starts as off
})

/** Turning saving off must say what happens to the lines saved so far. */
export const saveLogsBody = z.discriminatedUnion(
  'enabled',
  [
    z.object({ enabled: z.literal(true) }),
    z.object({ enabled: z.literal(false), keep: z.boolean('Choose whether to keep the saved logs') }),
  ],
  'Choose on or off',
)

export type NewConnection = z.infer<typeof createConnectionBody>
