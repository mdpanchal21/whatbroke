import { z } from 'zod'
import { REGION } from './connection-code.js'

export const createConnectionBody = z.object({
  name: z.string('Enter a name').trim().min(1, 'Enter a name').max(100, 'That name is too long'),
  region: z.string('Choose a region').regex(REGION, 'Choose a valid region'),
})
export const connectBody = z.object({
  code: z.string('Paste the connection code').max(2000, 'That connection code is too long'),
})

export type NewConnection = z.infer<typeof createConnectionBody>
