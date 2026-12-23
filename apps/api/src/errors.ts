import type { ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'

/** An error whose message is safe to show to the user. */
export class UserError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof UserError) return void res.status(err.status).json({ error: err.message })
  if (err instanceof ZodError) return void res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input' })
  // Bad JSON, body too large, and similar errors from Express itself.
  if (err.expose && err.status < 500) return void res.status(err.status).json({ error: 'Invalid request' })
  console.error(err)
  res.status(500).json({ error: 'Something went wrong. Please try again.' })
}
