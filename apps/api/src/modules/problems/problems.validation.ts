import { z } from 'zod'

export const problemsQuery = z.object({ fixed: z.stringbool('Choose true or false').default(false) })
export const fixedBody = z.object({ fixed: z.boolean('Choose true or false') })
