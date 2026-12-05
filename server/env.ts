import 'dotenv/config'

import { configureAi } from './ai-config'

function clean(value: string | undefined): string {
  return (value ?? '').trim()
}

export const env = {
  port: Number(process.env.API_PORT ?? 8788),
  mongoUri: clean(process.env.MONGODB_URI),
  openaiKey: clean(process.env.OPENAI_API_KEY),
  openaiBaseUrl: (clean(process.env.OPENAI_BASE_URL) || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  openaiModel: clean(process.env.OPENAI_MODEL) || 'gpt-4o-mini',
  geminiKey: clean(process.env.GEMINI_API_KEY),
  geminiModel: clean(process.env.GEMINI_MODEL) || 'gemini-2.5-flash',
}

configureAi({
  openaiKey: env.openaiKey,
  openaiBaseUrl: env.openaiBaseUrl,
  openaiModel: env.openaiModel,
  geminiKey: env.geminiKey,
  geminiModel: env.geminiModel,
})

export const aiProvider = env.geminiKey ? 'gemini' : env.openaiKey ? 'openai' : 'none'
export const aiModel = env.geminiKey ? env.geminiModel : env.openaiKey ? env.openaiModel : 'deterministic parser'
export const aiConfigured = Boolean(env.geminiKey || env.openaiKey)
