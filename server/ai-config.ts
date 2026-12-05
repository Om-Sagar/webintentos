/**
 * AI interpreter settings, held in one mutable place so the same engine code
 * can run under Node (reading process.env) and under a Cloudflare Worker
 * (reading its own bindings) without either one importing the other's runtime.
 */
export interface AiConfig {
  configured: boolean
  provider: 'gemini' | 'openai' | 'none'
  model: string
  openaiKey: string
  openaiBaseUrl: string
  openaiModel: string
  geminiKey: string
  geminiModel: string
}

const EMPTY: AiConfig = {
  configured: false,
  provider: 'none',
  model: 'deterministic parser',
  openaiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  geminiKey: '',
  geminiModel: 'gemini-2.5-flash',
}

let current: AiConfig = { ...EMPTY }

export interface AiConfigInput {
  openaiKey: string
  openaiBaseUrl: string
  openaiModel: string
  geminiKey: string
  geminiModel: string
}

export function configureAi(input: Partial<AiConfigInput>): void {
  const openaiKey = (input.openaiKey ?? '').trim()
  const geminiKey = (input.geminiKey ?? '').trim()
  const openaiBaseUrl = (input.openaiBaseUrl ?? EMPTY.openaiBaseUrl).replace(/\/+$/, '')
  const openaiModel = (input.openaiModel ?? EMPTY.openaiModel).trim() || EMPTY.openaiModel
  const geminiModel = (input.geminiModel ?? EMPTY.geminiModel).trim() || EMPTY.geminiModel

  current = {
    configured: Boolean(geminiKey || openaiKey),
    provider: geminiKey ? 'gemini' : openaiKey ? 'openai' : 'none',
    model: geminiKey ? geminiModel : openaiKey ? openaiModel : EMPTY.model,
    openaiKey,
    openaiBaseUrl,
    openaiModel,
    geminiKey,
    geminiModel,
  }
}

export function getAiConfig(): AiConfig {
  return current
}
