import express from 'express'
import type { ErrorRequestHandler, RequestHandler } from 'express'
import cors from 'cors'

import { ApiError } from './errors'
import { router } from './routes'
import type { Repo } from './repo/types'

const fallback: RequestHandler = (_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'That API route does not exist.' } })
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ApiError) {
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    })
    return
  }
  console.error('[api] unhandled error', error)
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'The server hit an unexpected error. Nothing was reported as successful.',
    },
  })
}

export function createApp(repo: Repo) {
  const app = express()
  app.locals.repo = repo
  app.disable('x-powered-by')
  app.use(cors())
  app.use(express.json({ limit: '1mb' }))
  app.use('/api', router)
  app.use('/api', fallback)
  app.use(errorHandler)
  return app
}
