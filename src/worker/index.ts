interface Fetcher {
  fetch(request: Request): Promise<Response>
}

interface Env {
  ASSETS: Fetcher
}

// The SPA shell. All application data comes from the Express API in server/,
// which runs separately (see README) and is proxied at /api during development.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return env.ASSETS.fetch(request)
  },
}
