import { createApi, jsonError } from './api'
import type { WorkerEnv } from './api'

// Cloudflare entry point: /api is served by the ported engine over D1, and
// everything else falls through to the built SPA assets.
const app = createApi()

const withApiErrors = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await app.fetch(request, env)
      } catch (error) {
        const { body, status } = jsonError(error)
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        })
      }
    }

    return env.ASSETS.fetch(request)
  },
}

export default withApiErrors
