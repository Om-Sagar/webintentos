import { openRepo } from './repo'
import type { Repo } from './repo/types'
import { createApi } from '../src/worker/api'
import type { WorkerEnv } from '../src/worker/api'

/**
 * Vercel entry point. One Node function serves every /api route (see the
 * /api/:path* rewrite in vercel.json) on top of the shared engine in
 * src/worker/api.ts, using the Node data driver from server/repo: MongoDB when
 * MONGODB_URI is set, otherwise the file store (on Vercel it lives in /tmp,
 * the only writable location on a serverless instance).
 *
 * scripts/build-vercel-api.mjs bundles this file into api/index.cjs, because
 * Vercel transpiles each source file separately and Node's ESM loader rejects
 * the extensionless imports this codebase uses.
 */

let opening: Promise<Repo> | null = null

function repo(): Promise<Repo> {
  if (!opening) {
    opening = openRepo().catch((error: unknown) => {
      opening = null
      throw error
    })
  }
  return opening
}

const app = createApi(() => repo())

// The workspace runs without sign-in, so the function needs no bindings; the
// Hono app still receives the request's original URL after the rewrite.
const bindings = {} as WorkerEnv

export default {
  fetch: (request: Request) => app.fetch(request, bindings),
}
