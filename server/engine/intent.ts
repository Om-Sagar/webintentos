import type { IntentInterpretation, Product } from '../../shared/types'
import { getAiConfig } from '../ai-config'
import type { Repo } from '../repo/types'
import { ACTIONS, getAction } from './actions'

interface RawInterpretation {
  intent?: unknown
  entity?: unknown
  operation?: unknown
  filters?: unknown
  requiredActions?: unknown
  requiresClarification?: unknown
  clarificationQuestion?: unknown
  confidence?: unknown
}

const ENTITIES = ['products', 'payments', 'reports', 'unknown'] as const
const ACTION_IDS = ACTIONS.map((action) => action.id)

const SYSTEM_PROMPT = `You are the intent interpreter for WebIntentOS, an intent-driven business operations app.
Convert the user's request into ONE JSON object. Never execute anything and never decide permissions.

Available actions (requiredActions MUST use only these ids):
${ACTIONS.map((action) => `- ${action.id}: ${action.description}`).join('\n')}

Return exactly this JSON shape:
{
  "intent": "snake_case_intent_name",
  "entity": "products" | "payments" | "reports" | "unknown",
  "operation": "short_snake_case_operation",
  "filters": {
    "dateRange": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" } | null,
    "status": "paid" | "failed" | "pending" | "refunded" | null,
    "search": "string or null",
    "maxPrice": number or null,
    "minPrice": number or null,
    "category": "string or null",
    "brand": "string or null",
    "sort": "price_asc" | "price_desc" | "name" | null,
    "productIds": ["catalog product ids"] or null,
    "transactionId": "TXN…" or null,
    "productId": "catalog product id" or null,
    "price": number or null,
    "stockStatus": "in_stock" | "low_stock" | "out_of_stock" | null,
    "format": "csv" | "pdf" | null
  },
  "requiredActions": ["one or more action ids"],
  "requiresClarification": boolean,
  "clarificationQuestion": "string or null",
  "confidence": number between 0 and 1
}

Rules:
- requiredActions must be the minimal set needed, in a sensible order. Include fetch_* actions before transforms and generate_* actions.
- Use generate_sales_report, generate_payment_report or generate_product_report when a report is requested.
- Use investigate_payment_failure only when a specific transaction is being diagnosed.
- Use compare_products only when at least two concrete catalog products can be identified. Otherwise set requiresClarification and ask which products.
- If the request is missing essential identifiers, ask one short clarification question and keep requiredActions minimal.
- Never invent product ids, transactions, amounts or failure reasons.
- Do not answer with prose, markdown fences or any keys outside the JSON shape.`

function extractText(payload: unknown): string | null {
  const object = payload as Record<string, unknown>
  const choices = object?.choices as Array<{ message?: { content?: unknown } }> | undefined
  const content = choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  const candidates = object?.candidates as
    | Array<{ content?: { parts?: Array<{ text?: unknown }> } }>
    | undefined
  const geminiText = candidates?.[0]?.content?.parts?.map((part) => part.text).find((text) => typeof text === 'string')
  return typeof geminiText === 'string' ? geminiText : null
}

async function callLLM(text: string, products: Product[]): Promise<RawInterpretation | null> {
  const ai = getAiConfig()
  if (!ai.configured) return null
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  const catalog = products.map((product) => ({ id: product.id, name: product.name, brand: product.brand }))
  const userPrompt = `Catalog products:\n${JSON.stringify(catalog)}\n\nUser request:\n${text}`

  try {
    let url: string
    let init: RequestInit
    if (ai.provider === 'gemini') {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${ai.geminiModel}:generateContent?key=${ai.geminiKey}`
      init = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      }
    } else {
      url = `${ai.openaiBaseUrl}/chat/completions`
      init = {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${ai.openaiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model: ai.openaiModel,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
        }),
      }
    }

    const response = await fetch(url, init)
    if (!response.ok) {
      console.warn(`[intent] ${ai.provider} returned ${response.status}; using the deterministic parser`)
      return null
    }
    const raw = extractText(await response.json())
    if (!raw) return null
    const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
    return JSON.parse(cleaned) as RawInterpretation
  } catch (error) {
    console.warn(`[intent] ${ai.provider} call failed (${(error as Error).message}); using the deterministic parser`)
    return null
  } finally {
    clearTimeout(timeout)
  }
}

function validateLLM(raw: RawInterpretation): IntentInterpretation | null {
  const entity = ENTITIES.includes(raw.entity as (typeof ENTITIES)[number])
    ? (raw.entity as IntentInterpretation['entity'])
    : 'unknown'
  const actions = Array.isArray(raw.requiredActions)
    ? [...new Set(raw.requiredActions.filter((id): id is string => typeof id === 'string' && ACTION_IDS.includes(id)))]
    : []
  if (!actions.length) return null
  const filters =
    raw.filters && typeof raw.filters === 'object' && !Array.isArray(raw.filters)
      ? (raw.filters as Record<string, unknown>)
      : {}
  const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : 0.75
  return {
    intent: typeof raw.intent === 'string' && raw.intent.trim() ? raw.intent.trim() : actions[0],
    entity,
    operation: typeof raw.operation === 'string' && raw.operation.trim() ? raw.operation.trim() : 'execute',
    filters,
    requiredActions: actions,
    requiresClarification: false,
    clarificationQuestion: null,
    destructive: false,
    source: 'llm',
    confidence: Math.min(0.99, Math.max(0, confidence)),
    explanation: typeof raw.clarificationQuestion === 'string' ? raw.clarificationQuestion : '',
  }
}

/* ---------------------------- Deterministic parser --------------------------- */

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

function iso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function monthRange(year: number, month: number): { start: string; end: string } {
  const start = new Date(Date.UTC(year, month, 1))
  const end = new Date(Date.UTC(year, month + 1, 0))
  return { start: iso(start), end: iso(end) }
}

function extractDateRange(text: string, now: Date): { start: string; end: string } | null {
  const explicit = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1])
  if (explicit.length >= 2) return { start: explicit[0], end: explicit[1] }

  if (/\blast\s+month\b|\bprevious\s+month\b/.test(text)) {
    const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
    return monthRange(previous.getUTCFullYear(), previous.getUTCMonth())
  }
  if (/\bthis\s+month\b/.test(text)) {
    return { start: monthRange(now.getUTCFullYear(), now.getUTCMonth()).start, end: iso(now) }
  }
  const lastDays = text.match(/\blast\s+(\d{1,2})\s+days\b/)
  if (lastDays) {
    const days = Math.min(90, Number(lastDays[1]))
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)))
    return { start: iso(start), end: iso(now) }
  }

  const monthMatch = text.match(
    new RegExp(`\\b(${MONTHS.join('|')})\\b(?:\\s+(20\\d{2}))?`),
  )
  if (monthMatch) {
    const month = MONTHS.indexOf(monthMatch[1])
    let year = monthMatch[2] ? Number(monthMatch[2]) : now.getUTCFullYear()
    if (!monthMatch[2] && month > now.getUTCMonth()) year -= 1
    return monthRange(year, month)
  }

  return null
}

function findProducts(text: string, products: Product[]): Product[] {
  const normalized = text.toLowerCase()
  const aliases: Record<string, string[]> = {
    prd_dell_xps14: ['xps', 'dell'],
    prd_apple_air: ['macbook', 'apple air'],
    prd_thinkpad_x1: ['thinkpad', 'x1 carbon'],
    prd_hp_spectre: ['spectre'],
    prd_asus_zenbook: ['zenbook'],
    prd_acer_swift: ['swift go', 'acer swift'],
    prd_lenovo_loq: ['loq'],
    prd_msi_prestige: ['prestige'],
    prd_razer_blade: ['razer', 'blade'],
    prd_surface7: ['surface laptop', 'surface 7'],
    prd_acer_aspire3: ['aspire 3'],
    prd_hp_15s: ['hp 15'],
  }
  return products.filter((product) => {
    if (normalized.includes(product.name.toLowerCase())) return true
    return (aliases[product.id] ?? []).some((alias) => normalized.includes(alias))
  })
}

function extractTransaction(text: string): string | null {
  const match = text.match(/\btxn[\s-]?(\d+)\b/i)
  return match ? `TXN${match[1]}` : null
}

function extractMaxPrice(text: string): number | null {
  const match = text.match(/(?:below|under|less than|up to|upto|cheaper than)\s*(?:₹|rs\.?|inr)?\s*([\d,]+)/i)
  if (!match) return null
  const value = Number(match[1].replaceAll(',', ''))
  return Number.isFinite(value) ? value : null
}

function detectStatus(text: string): string | null {
  if (/\bfailed?\b|\bdeclined\b/.test(text)) return 'failed'
  if (/\bpaid\b|\bsuccessful\b|\bcaptured\b/.test(text)) return 'paid'
  if (/\bpending\b|\bawaiting\b/.test(text)) return 'pending'
  if (/\brefunded?\b/.test(text)) return 'refunded'
  return null
}

function detectSort(text: string): string | null {
  if (/cheapest|lowest price|price low|ascending/.test(text)) return 'price_asc'
  if (/most expensive|highest price|price high|descending/.test(text)) return 'price_desc'
  if (/by name|alphabetical/.test(text)) return 'name'
  return null
}

function cleanFilters(filters: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== null && value !== '' && value !== undefined),
  )
}

function base(
  intent: string,
  entity: IntentInterpretation['entity'],
  operation: string,
  filters: Record<string, unknown>,
  requiredActions: string[],
  explanation: string,
  confidence: number,
): IntentInterpretation {
  return {
    intent,
    entity,
    operation,
    filters: cleanFilters(filters),
    requiredActions,
    requiresClarification: false,
    clarificationQuestion: null,
    destructive: false,
    source: 'deterministic',
    confidence,
    explanation,
  }
}

export function deterministicIntent(text: string, products: Product[], now = new Date()): IntentInterpretation {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ').trim()
  const range = extractDateRange(normalized, now)
  const dateFilters = range ? { dateRange: range } : {}
  const transactionId = extractTransaction(text)
  const status = detectStatus(normalized)
  const compared = findProducts(text, products)
  const productIds = compared.map((product) => product.id)
  const maxPrice = extractMaxPrice(normalized)
  const catalogIds = [...text.matchAll(/\bprd_[a-z0-9_]+/gi)].map((match) => match[0])
  const sort = detectSort(normalized)
  const wantsExport = /\bexport\b|\bdownload\b|\bcsv\b|\bpdf\b/.test(normalized)
  const exportFormat = /pdf/.test(normalized) ? 'pdf' : 'csv'

  // Destructive intent: wipe all payment records.
  if (/\b(delete|remove|wipe|clear|erase)\b/.test(normalized) && /\bpayments?\b|\btransactions?\b/.test(normalized)) {
    return {
      ...base(
        'delete_payments',
        'payments',
        'delete',
        { all: true },
        ['delete_payments'],
        'Removal of every payment record is a destructive, admin-only operation.',
        0.92,
      ),
      destructive: true,
    }
  }

  // Product maintenance.
  if (/\b(delete|remove)\b/.test(normalized) && /\bproduct\b|\blaptop\b/.test(normalized)) {
    const product = compared[0]
    const intent = base(
      'delete_product',
      'products',
      'delete',
      product ? { productId: product.id } : {},
      product ? ['delete_product'] : [],
      product ? `Deletion of ${product.name}.` : 'A product must be identified before it can be deleted.',
      0.85,
    )
    if (!product) {
      intent.requiresClarification = true
      intent.clarificationQuestion = 'Which product should be deleted? Name it exactly as it appears in the catalog.'
    }
    return { ...intent, destructive: true }
  }
  if (/\bupdate\b|\bchange\b|\bset\b/.test(normalized) && /\bproduct\b|\blaptop\b|\bprice\b|\bstock\b/.test(normalized)) {
    const product = compared[0]
    const priceMatch = normalized.match(/(?:to|at|price of)\s*(?:₹|rs\.?|inr)?\s*([\d,]{4,})/)
    const price = priceMatch ? Number(priceMatch[1].replaceAll(',', '')) : null
    const stock = /out of stock/.test(normalized)
      ? 'out_of_stock'
      : /low stock/.test(normalized)
        ? 'low_stock'
        : /in stock|restock/.test(normalized)
          ? 'in_stock'
          : null
    if (!product || (!price && !stock)) {
      return {
        ...base('update_product', 'products', 'update', {}, [], 'The product update is incomplete.', 0.5),
        requiresClarification: true,
        clarificationQuestion: !product
          ? 'Which product should I update, and what should its new price or stock status be?'
          : `What should change on ${product.name}: price or stock status?`,
      }
    }
    return base(
      'update_product',
      'products',
      'update',
      { productId: product.id, ...(price ? { price } : {}), ...(stock ? { stockStatus: stock } : {}) },
      ['update_product'],
      `Update ${product.name}${price ? ` to ₹${price.toLocaleString('en-IN')}` : ''}${
        stock ? ` with stock ${stock.replaceAll('_', ' ')}` : ''
      }.`,
      0.86,
    )
  }

  // Diagnose one transaction.
  if (/\b(why|reason|investigate|failed?|declined)\b/.test(normalized) && /payment|transaction|txn/.test(normalized) && transactionId) {
    return base(
      'investigate_payment_failure',
      'payments',
      'investigate',
      { transactionId },
      ['investigate_payment_failure'],
      `Diagnose ${transactionId} using only its stored gateway record.`,
      0.93,
    )
  }

  // Compare products.
  if (/\bcompare\b/.test(normalized)) {
    if (productIds.length + catalogIds.length < 2) {
      return {
        ...base('compare_products', 'products', 'compare', {}, [], 'A comparison needs at least two catalog products.', 0.6),
        requiresClarification: true,
        clarificationQuestion:
          'Which products would you like to compare? Name at least two, for example “Dell XPS 14” and “Apple MacBook Air M3”.',
      }
    }
    const ids = [...new Set([...productIds, ...catalogIds])]
    return base(
      'compare_products',
      'products',
      'compare',
      { productIds: ids },
      ['compare_products'],
      `Compare ${compared.map((product) => product.name).join(', ')} on price, memory, processor and storage.`,
      0.94,
    )
  }

  // Reports.
  if (/\breport\b/.test(normalized)) {
    const productReport = /top[- ]?perform|best[- ]?sell|product performance|top product/.test(normalized)
    const paymentReport = /payment|transaction|failure|failed/.test(normalized)
    const salesReport = /sales|revenue|income/.test(normalized)
    if (!productReport && !paymentReport && !salesReport) {
      return {
        ...base('generate_report', 'reports', 'generate', dateFilters, [], 'The report type is ambiguous.', 0.45),
        requiresClarification: true,
        clarificationQuestion:
          'Which report should I generate: a sales report, a payment report, or a product performance report?',
      }
    }
    const targetRange = range ?? (() => {
      const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
      return monthRange(previous.getUTCFullYear(), previous.getUTCMonth())
    })()
    const filters: Record<string, unknown> = { dateRange: targetRange }
    if (paymentReport && status) filters.status = status
    const actions: string[] = []
    if (productReport) {
      actions.push('generate_product_report')
    } else if (paymentReport) {
      actions.push('fetch_payments')
      if (status) actions.push('filter_payments')
      actions.push('generate_payment_report')
    } else {
      actions.push('generate_sales_report')
    }
    if (wantsExport) actions.push('export_report')
    const type = productReport ? 'product performance' : paymentReport ? 'payment' : 'sales'
    return base(
      `generate_${productReport ? 'product' : paymentReport ? 'payment' : 'sales'}_report`,
      'reports',
      status ? 'filter_and_generate_report' : 'aggregate_and_generate',
      { ...filters, ...(wantsExport ? { format: exportFormat } : {}) },
      [...new Set(actions)],
      `Build a ${type} report for ${targetRange.start} to ${targetRange.end}${
        wantsExport ? ` and export it as ${exportFormat.toUpperCase()}` : ''
      }.`,
      0.9,
    )
  }

  // Payments listing.
  if (/\bpayments?\b|\btransactions?\b/.test(normalized)) {
    const filters: Record<string, unknown> = { ...dateFilters }
    if (status) filters.status = status
    if (transactionId) filters.search = transactionId
    return base(
      'list_payments',
      'payments',
      'filter',
      filters,
      status ? ['fetch_payments', 'filter_payments'] : ['fetch_payments'],
      `Fetch ${status ? `${status} ` : ''}payments${range ? ` from ${range.start} to ${range.end}` : ''}.`,
      0.9,
    )
  }

  // Products listing / filtering.
  if (/\bproducts?\b|\blaptops?\b|\bcatalog\b/.test(normalized)) {
    const filters: Record<string, unknown> = {}
    if (maxPrice !== null) filters.maxPrice = maxPrice
    if (sort) filters.sort = sort
    if (/\bgaming\b/.test(normalized)) filters.category = 'Gaming'
    if (/\bbusiness\b/.test(normalized)) filters.category = 'Business'
    if (/\bultrabook/.test(normalized)) filters.category = 'Ultrabook'
    if (/\beveryday\b/.test(normalized)) filters.category = 'Everyday'
    const hasFilter = Object.keys(filters).length > 0
    return base(
      hasFilter ? 'filter_products' : 'search_products',
      'products',
      'filter',
      filters,
      [hasFilter ? 'filter_products' : 'search_products'],
      hasFilter ? 'Filter the catalog using the requested constraints.' : 'Search the product catalog.',
      0.82,
    )
  }

  return {
    ...base('unsupported', 'unknown', 'none', {}, [], 'This request does not map to a registered action.', 0),
    requiresClarification: true,
    clarificationQuestion:
      'I can work with products, payments and reports. Try “Find failed payments from November” or “Compare the Dell XPS 14 and MacBook Air M3”.',
  }
}

export function clarify(interpretation: IntentInterpretation, products: Product[]): IntentInterpretation {
  const next = { ...interpretation }
  const actions = next.requiredActions.filter((id) => getAction(id))
  next.requiredActions = [...new Set(actions)]
  next.destructive = next.requiredActions.some((id) => getAction(id)?.destructive)

  if (!next.requiredActions.length) {
    next.requiresClarification = true
    next.clarificationQuestion =
      next.clarificationQuestion ??
      'I can work with products, payments and reports. What would you like to do?'
    return next
  }

  if (next.requiredActions.includes('compare_products')) {
    const ids = Array.isArray(next.filters.productIds)
      ? (next.filters.productIds as string[])
      : []
    const known = ids.filter((id) => products.some((product) => product.id === id))
    next.filters.productIds = known
    if (known.length < 2) {
      next.requiresClarification = true
      next.clarificationQuestion =
        next.clarificationQuestion ??
        'Which products would you like to compare? Name at least two from the catalog.'
    }
  }

  if (next.requiredActions.includes('investigate_payment_failure') && !next.filters.transactionId) {
    next.requiresClarification = true
    next.clarificationQuestion =
      next.clarificationQuestion ?? 'Which transaction should I investigate? Send the transaction ID, for example TXN1024.'
  }

  if (
    (next.requiredActions.includes('update_product') || next.requiredActions.includes('delete_product')) &&
    !next.filters.productId
  ) {
    next.requiresClarification = true
    next.clarificationQuestion =
      next.clarificationQuestion ?? 'Which catalog product should I change?'
  }

  if (next.requiresClarification && !next.clarificationQuestion) {
    next.clarificationQuestion = 'I need one more detail before I can run this safely.'
  }

  return next
}

export async function interpret(text: string, repo: Repo): Promise<IntentInterpretation> {
  const products = await repo.products.list()
  const ai = getAiConfig()
  if (ai.configured) {
    const raw = await callLLM(text, products)
    if (raw) {
      const validated = validateLLM(raw)
      if (validated) {
        return clarify({ ...validated, explanation: `${ai.model} interpretation, validated against the action registry.` }, products)
      }
      console.warn('[intent] LLM output failed validation; using the deterministic parser')
    }
  }
  return clarify(deterministicIntent(text, products), products)
}
