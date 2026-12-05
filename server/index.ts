import { createApp } from './app'
import { env, aiConfigured, aiModel, aiProvider } from './env'
import { openRepo } from './repo'

const repo = await openRepo()
const app = createApp(repo)

const server = app.listen(env.port, '127.0.0.1', () => {
  console.log(`[api] WebIntentOS backend listening on http://127.0.0.1:${env.port}`)
  console.log(`[api] data driver: ${repo.detail}`)
  console.log(
    aiConfigured
      ? `[api] intent interpreter: ${aiProvider} · ${aiModel}`
      : '[api] intent interpreter: deterministic local parser (set OPENAI_API_KEY or GEMINI_API_KEY for LLM interpretation)',
  )
})

async function shutdown() {
  server.close()
  await repo.close()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
