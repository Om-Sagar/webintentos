import { Hono } from 'hono'
import type { Context } from 'hono'

import { PERMISSIONS } from '../../shared/permissions'
import type {
  AuditEntry,
  MeResponse,
  Payment,
  PermissionKey,
  PlanResponse,
  Product,
  Report,
  Role,
  SessionUser,
  SettingsStatus,
  StockStatus,
  Workflow,
} from '../../shared/types'
import { configureAi, getAiConfig } from '../../server/ai-config'
import { ApiError, badRequest, conflict, forbidden, notFound } from '../../server/errors'
import { interpret } from '../../server/engine/intent'
import { buildPlan, isDestructive, planPermissions } from '../../server/engine/planner'
import { cancelWorkflow, executeIntent, retryWorkflow } from '../../server/engine/execute'
import { D1Repo } from '../../server/repo/d1'
import type { D1Database } from '../../server/repo/d1'
import type { Repo } from '../../server/repo/types'
import {
  computePaymentReport,
  computeProductReport,
  computeSalesReport,
  formatDate,
  generateId,
  isValidDate,
  reportToCsv,
} from '../../server/reports/compute'
import { reportToPdf } from '../../server/reports/pdf'
import { buildSeedPayload } from '../../server/seed'
import { recordAudit } from '../../server/services/audit'
import { createPayment } from '../../server/services/payments'
import { has, permissionMatrix, rolePermissions } from '../../server/services/permissions'
import { buildOverview, toWorkflowSummary, visibleAudit, visibleWorkflows } from '../../server/services/summaries'

export interface WorkerEnv {
  ASSETS: { fetch(request: Request): Promise<Response> }
  DB: D1Database
  OPENAI_API_KEY?: string
  OPENAI_BASE_URL?: string
  OPENAI_MODEL?: string
  GEMINI_API_KEY?: string
  GEMINI_MODEL?: string
}

type Bindings = { Bindings: WorkerEnv }
type Ctx = Context<Bindings>

/** The workspace runs without sign-in; every request acts as its owner. */
const WORKSPACE_USER_ID = 'usr_admin'

let seeding: Promise<void> | null = null

function readyRepo(env: WorkerEnv): Repo {
  configureAi({
    openaiKey: env.OPENAI_API_KEY ?? '',
    openaiBaseUrl: env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    openaiModel: env.OPENAI_MODEL ?? 'gpt-4o-mini',
    geminiKey: env.GEMINI_API_KEY ?? '',
    geminiModel: env.GEMINI_MODEL ?? 'gemini-2.5-flash',
  })
  const repo = new D1Repo(env.DB)
  if (!seeding) {
    seeding = repo
      .init()
      .then(async () => {
        const counts = await repo.counts()
        if (counts.users > 0) return
        const payload = await buildSeedPayload({ hashPassword: async () => 'no-login-required' })
        await repo.batchSeed(payload)
        console.log(`[seed] ready: ${payload.users.length} users, ${payload.products.length} products, ${payload.payments.length} payments`)
      })
      .catch((error: unknown) => {
        seeding = null
        throw error
      })
  }
  return repo
}

async function defaultStore(c: Ctx): Promise<Repo> {
  const repo = readyRepo(c.env)
  await seeding
  return repo
}

/** Where a route gets its repository: the D1 binding here, a Node driver on Vercel. */
export type RepoSource = (c: Ctx) => Promise<Repo>

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

async function jsonBody(c: Ctx): Promise<Record<string, unknown>> {
  const parsed = await c.req.json().catch(() => null)
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
}

async function workspaceUser(repo: Repo): Promise<SessionUser> {
  const record = await repo.users.findById(WORKSPACE_USER_ID)
  if (!record) {
    throw new ApiError(503, 'WORKSPACE_UNAVAILABLE', 'The workspace owner is missing from the data store. Re-seed and try again.')
  }
  return { id: record.id, name: record.name, email: record.email, role: record.role }
}

async function guard(repo: Repo, user: SessionUser, key: PermissionKey): Promise<void> {
  const granted = await rolePermissions(repo, user.role)
  if (has(granted, key)) return
  await recordAudit(repo, {
    user,
    intent: `Permission check for ${key}`,
    actionId: key,
    actionLabel: 'Permission check',
    workflowId: null,
    result: 'denied',
    permission: { key, granted: false },
    message: `Blocked: ${key} is not granted to the ${user.role} role.`,
    verification: 'failed',
    error: 'PERMISSION_DENIED',
  })
  throw forbidden(`Your role does not include “${key}”. This attempt was recorded.`)
}

function productInput(body: Record<string, unknown>): Partial<Product> {
  const input: Partial<Product> = {}
  const name = str(body.name)
  const brand = str(body.brand)
  const category = str(body.category)
  const ram = str(body.ram)
  const processor = str(body.processor)
  const storage = str(body.storage)
  const description = str(body.description)
  const stockStatus = str(body.stockStatus) as StockStatus
  const price = Number(body.price)
  if (name) input.name = name
  if (brand) input.brand = brand
  if (category) input.category = category
  if (ram) input.ram = ram
  if (processor) input.processor = processor
  if (storage) input.storage = storage
  if (description) input.description = description
  if (['in_stock', 'low_stock', 'out_of_stock'].includes(stockStatus)) input.stockStatus = stockStatus
  if (Number.isFinite(price) && price > 0) input.price = Math.round(price)
  return input
}

async function findPayment(repo: Repo, identifier: string): Promise<Payment | null> {
  return (await repo.payments.findById(identifier)) ?? (await repo.payments.findByTransactionId(identifier.toUpperCase()))
}

function canControl(workflow: Workflow, user: SessionUser): boolean {
  return workflow.createdBy.id === user.id || user.role === 'admin'
}

export function createApi(repoSource?: RepoSource) {
  const store: RepoSource = repoSource ?? defaultStore
  const app = new Hono<Bindings>()

  app.onError((error, c) => {
    const { body, status } = jsonError(error)
    return c.json(body, status as 400)
  })

  app.notFound((c) =>
    c.json({ error: { code: 'NOT_FOUND', message: 'That API route does not exist.' } }, 404),
  )

  /* -------------------------------- Workspace ------------------------------- */

  app.get('/api/auth/me', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    const body: MeResponse = { user, permissions: [...(await rolePermissions(repo, user.role))] }
    return c.json(body)
  })

  app.get('/api/overview', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    const workflows = await repo.workflows.list()
    const audit = await repo.audit.list()
    return c.json(buildOverview(visibleWorkflows(workflows, user), visibleAudit(audit, user), repo))
  })

  /* ------------------------------ Intent engine ----------------------------- */

  app.post('/api/intent/interpret', async (c) => {
    const repo = await store(c)
    await workspaceUser(repo)
    const body = await jsonBody(c)
    const text = str(body.text)
    if (text.length < 3) throw badRequest('Describe what you want to accomplish.')
    if (text.length > 2000) throw badRequest('Keep the intent under 2,000 characters.')
    return c.json({ interpretation: await interpret(text, repo) })
  })

  app.post('/api/intent/plan', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    const body = await jsonBody(c)
    const text = str(body.text)
    if (text.length < 3) throw badRequest('Describe what you want to accomplish.')

    const interpretation = await interpret(text, repo)
    if (interpretation.requiresClarification) {
      const payload: PlanResponse = {
        interpretation,
        steps: [],
        permissions: [],
        requiresClarification: true,
        clarificationQuestion: interpretation.clarificationQuestion,
        blocked: false,
        destructive: false,
      }
      return c.json(payload)
    }

    const steps = buildPlan(interpretation)
    const required = planPermissions(steps)
    const granted = await rolePermissions(repo, user.role)
    const permissions = required.map((key) => ({ key, granted: has(granted, key) }))
    const payload: PlanResponse = {
      interpretation,
      steps: steps.map((step) => ({
        id: step.id,
        label: step.label,
        description: step.description,
        kind: step.kind,
        actionId: step.actionId,
        dependsOn: step.dependsOn,
        permission: step.permission,
        destructive: step.destructive,
      })),
      permissions,
      requiresClarification: false,
      clarificationQuestion: null,
      blocked: permissions.some((permission) => !permission.granted),
      destructive: isDestructive(steps),
    }
    return c.json(payload)
  })

  app.post('/api/intent/execute', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    const body = await jsonBody(c)
    const workflowId = str(body.workflowId)
    const text = str(body.text)
    if (!workflowId && text.length < 3) throw badRequest('Describe what you want to accomplish.')
    const result = await executeIntent({
      text,
      user,
      repo,
      confirmDestructive: Boolean(body.confirmDestructive),
      simulateFailAt: str(body.simulateFailAt) || null,
      workflowId: workflowId || null,
    })
    return c.json(result)
  })

  /* -------------------------------- Products -------------------------------- */

  app.get('/api/products/compare', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.read')
    const ids = (c.req.query('ids') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
    if (ids.length < 2) throw badRequest('Pick at least two products to compare.')
    const found = await repo.products.findByIds(ids)
    const missing = ids.filter((id) => !found.some((product) => product.id === id))
    if (missing.length) throw notFound(`No catalog record for ${missing.join(', ')}.`)
    const products = ids.map((id) => found.find((product) => product.id === id)!)
    const rows = [
      { label: 'Price', values: products.map((product) => `₹${product.price.toLocaleString('en-IN')}`) },
      { label: 'RAM', values: products.map((product) => product.ram) },
      { label: 'Processor', values: products.map((product) => product.processor) },
      { label: 'Storage', values: products.map((product) => product.storage) },
      { label: 'Category', values: products.map((product) => product.category) },
      { label: 'Stock', values: products.map((product) => product.stockStatus.replaceAll('_', ' ')) },
    ]
    const cheapest = [...products].sort((a, b) => a.price - b.price)[0]
    return c.json({
      comparison: {
        products,
        rows,
        best: [
          {
            label: 'Lowest price',
            productId: cheapest.id,
            productName: cheapest.name,
            value: `₹${cheapest.price.toLocaleString('en-IN')}`,
          },
        ],
      },
    })
  })

  app.get('/api/products', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.read')
    const search = (c.req.query('search') ?? '').trim().toLowerCase()
    const category = (c.req.query('category') ?? '').trim().toLowerCase()
    const maxPrice = Number((c.req.query('maxPrice') ?? '').trim() || Number.NaN)
    const sort = (c.req.query('sort') ?? '').trim()
    let products = await repo.products.list()
    if (search) {
      products = products.filter((product) =>
        [product.name, product.brand, product.category, product.processor, product.description]
          .join(' ')
          .toLowerCase()
          .includes(search),
      )
    }
    if (category) products = products.filter((product) => product.category.toLowerCase() === category)
    if (Number.isFinite(maxPrice)) products = products.filter((product) => product.price <= maxPrice)
    if (sort === 'price_asc') products.sort((a, b) => a.price - b.price)
    else if (sort === 'price_desc') products.sort((a, b) => b.price - a.price)
    else if (sort === 'name') products.sort((a, b) => a.name.localeCompare(b.name))
    else products.sort((a, b) => a.price - b.price)
    return c.json({ products })
  })

  app.get('/api/products/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.read')
    const product = await repo.products.findById(c.req.param('id'))
    if (!product) throw notFound('That product does not exist.')
    return c.json({ product })
  })

  app.post('/api/products', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.write')
    const input = productInput(await jsonBody(c))
    if (!input.name || !input.brand || !input.category || !input.price || !input.stockStatus) {
      throw badRequest('Name, brand, category, price and stock status are required.')
    }
    const timestamp = new Date().toISOString()
    const product: Product = {
      id: generateId('prd'),
      name: input.name,
      brand: input.brand,
      category: input.category,
      price: input.price,
      ram: input.ram ?? '16GB',
      processor: input.processor ?? 'Not specified',
      storage: input.storage ?? '512GB SSD',
      description: input.description ?? '',
      stockStatus: input.stockStatus,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await repo.products.create(product)
    const stored = await repo.products.findById(product.id)
    if (!stored) throw new ApiError(500, 'WRITE_FAILED', 'The product was written but could not be read back.')
    await recordAudit(repo, {
      user,
      intent: `Create product ${product.name}`,
      actionId: 'create_product',
      actionLabel: 'Create product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.write', granted: true },
      message: `Created ${product.name} and verified the stored record.`,
      verification: 'passed',
    })
    return c.json({ product: stored }, 201)
  })

  app.put('/api/products/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.write')
    const productId = c.req.param('id')
    const existing = await repo.products.findById(productId)
    if (!existing) throw notFound('That product does not exist.')
    const input = productInput(await jsonBody(c))
    if (!Object.keys(input).length) throw badRequest('Send at least one product field to update.')
    const updated = await repo.products.update(productId, { ...input, updatedAt: new Date().toISOString() })
    const stored = await repo.products.findById(productId)
    const verified = Object.entries(input).every(
      ([key, value]) => (stored as unknown as Record<string, unknown>)?.[key] === value,
    )
    if (!verified) throw new ApiError(500, 'VERIFICATION_FAILED', 'The stored product did not match the update.')
    await recordAudit(repo, {
      user,
      intent: `Update product ${existing.name}`,
      actionId: 'update_product',
      actionLabel: 'Update product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.write', granted: true },
      message: `Updated ${existing.name}; fields verified after write.`,
      verification: 'passed',
    })
    return c.json({ product: stored ?? updated })
  })

  app.delete('/api/products/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'products.delete')
    const productId = c.req.param('id')
    const existing = await repo.products.findById(productId)
    if (!existing) throw notFound('That product does not exist.')
    await repo.products.remove(productId)
    const stored = await repo.products.findById(productId)
    if (stored) throw new ApiError(500, 'VERIFICATION_FAILED', 'The product is still readable after deletion.')
    await recordAudit(repo, {
      user,
      intent: `Delete product ${existing.name}`,
      actionId: 'delete_product',
      actionLabel: 'Delete product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.delete', granted: true },
      message: `Deleted ${existing.name}; the record is gone.`,
      verification: 'passed',
    })
    return c.json({ deleted: true })
  })

  /* -------------------------------- Payments -------------------------------- */

  app.get('/api/payments', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'payments.read')
    const status = (c.req.query('status') ?? '').trim()
    const search = (c.req.query('search') ?? '').trim().toLowerCase()
    const from = (c.req.query('from') ?? '').trim()
    const to = (c.req.query('to') ?? '').trim()
    if (from && !isValidDate(from)) throw badRequest('“from” must be YYYY-MM-DD.')
    if (to && !isValidDate(to)) throw badRequest('“to” must be YYYY-MM-DD.')
    let payments = await repo.payments.list()
    if (user.role === 'employee') payments = payments.filter((payment) => payment.assignedTo === user.id)
    payments = payments.filter((payment) => {
      const day = payment.createdAt.slice(0, 10)
      if (from && day < from) return false
      if (to && day > to) return false
      if (status && payment.status !== status) return false
      if (search) {
        const haystack = [
          payment.transactionId,
          payment.customerName,
          payment.customerId,
          payment.method,
          payment.productName ?? '',
          payment.gatewayResponse,
          payment.failureReason ?? '',
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(search)) return false
      }
      return true
    })
    payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const scopedNote = user.role === 'employee' ? 'Showing only transactions assigned to you.' : null
    return c.json({ payments, scopedNote })
  })

  app.post('/api/payments', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'payments.write')
    const payment = await createPayment(repo, user, await jsonBody(c))
    return c.json({ payment }, 201)
  })

  app.get('/api/payments/:id/investigate', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'payments.investigate')
    const payment = await findPayment(repo, c.req.param('id'))
    if (!payment) throw notFound('That transaction does not exist.')
    if (user.role === 'employee' && payment.assignedTo !== user.id) {
      throw forbidden('This transaction is outside the records assigned to you.')
    }
    const available = payment.status === 'failed' && Boolean(payment.failureReason)
    const reasons = payment.failureReason ? payment.failureReason.split(';').map((reason) => reason.trim()) : []
    const explanation =
      payment.status !== 'failed'
        ? `${payment.transactionId} is ${payment.status}; the stored record contains no failure to explain.`
        : payment.failureReason
          ? `${payment.transactionId} failed because the gateway reported: ${payment.failureReason}. Customer ${payment.customerName}, ₹${payment.amount.toLocaleString('en-IN')} via ${payment.method} on ${formatDate(payment.createdAt)}.`
          : `${payment.transactionId} is marked failed, but no failure reason or gateway message was stored for it.`
    await recordAudit(repo, {
      user,
      intent: `Investigate ${payment.transactionId}`,
      actionId: 'investigate_payment_failure',
      actionLabel: 'Investigate payment failure',
      workflowId: null,
      params: { transactionId: payment.transactionId },
      permission: { key: 'payments.investigate', granted: true },
      result: 'success',
      message: explanation,
      verification: 'passed',
    })
    return c.json({
      payment,
      analysis: {
        transactionId: payment.transactionId,
        available,
        reasons,
        explanation,
        gatewayResponse: payment.gatewayResponse,
        status: payment.status,
      },
    })
  })

  app.get('/api/payments/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'payments.read')
    const payment = await findPayment(repo, c.req.param('id'))
    if (!payment) throw notFound('That transaction does not exist.')
    if (user.role === 'employee' && payment.assignedTo !== user.id) {
      throw forbidden('This transaction is outside the records assigned to you.')
    }
    return c.json({ payment })
  })

  /* --------------------------------- Reports -------------------------------- */

  app.get('/api/reports', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'reports.read')
    const reports = await repo.reports.list()
    reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return c.json({ reports })
  })

  app.post('/api/reports/generate', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'reports.generate')
    const body = await jsonBody(c)
    const type = str(body.type)
    const start = str(body.start)
    const end = str(body.end)
    if (!['sales', 'payments', 'products'].includes(type)) throw badRequest('Choose sales, payments or products.')
    if (!isValidDate(start) || !isValidDate(end)) throw badRequest('Choose a valid start and end date.')
    if (start > end) throw badRequest('The start date must be before the end date.')

    let payments = await repo.payments.list()
    if (user.role === 'employee') payments = payments.filter((payment) => payment.assignedTo === user.id)
    const products = await repo.products.list()
    const computed =
      type === 'sales'
        ? computeSalesReport(payments, products, start, end)
        : type === 'payments'
          ? computePaymentReport(payments, start, end)
          : computeProductReport(payments, products, start, end)

    const report: Report = {
      id: generateId('rpt'),
      type: type as Report['type'],
      title: computed.title,
      range: { start, end },
      createdAt: new Date().toISOString(),
      workflowId: null,
      summary: computed.summary,
      chart: computed.chart,
      table: computed.table,
      exports: [],
    }
    await repo.reports.create(report)
    const stored = await repo.reports.findById(report.id)
    const verified = Boolean(stored) && stored?.summary[0]?.value === computed.summary[0]?.value
    if (!verified) throw new ApiError(500, 'VERIFICATION_FAILED', 'The report was saved but its totals did not verify.')
    await recordAudit(repo, {
      user,
      intent: `Generate ${type} report ${start} to ${end}`,
      actionId: `generate_${type === 'products' ? 'product' : type}_report`,
      actionLabel: `Generate ${type} report`,
      workflowId: null,
      params: { from: start, to: end },
      permission: { key: 'reports.generate', granted: true },
      result: 'success',
      message: `Generated ${report.title} and verified its totals.`,
      verification: 'passed',
    })
    return c.json({ report: stored }, 201)
  })

  app.get('/api/reports/:id/export', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'reports.export')
    const report = await repo.reports.findById(c.req.param('id'))
    if (!report) throw notFound('That report does not exist.')
    const format = (c.req.query('format') ?? 'csv').trim() || 'csv'
    if (format !== 'csv' && format !== 'pdf') throw badRequest('Choose csv or pdf.')

    const csv = format === 'csv' ? reportToCsv(report) : null
    const pdfBytes = format === 'csv' ? null : reportToPdf(report)
    const bytes = csv !== null ? new TextEncoder().encode(csv).byteLength : (pdfBytes?.byteLength ?? 0)
    const fileName = `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`
    const now = new Date().toISOString()
    await repo.reports.update(report.id, {
      exports: [...report.exports, { format, createdAt: now, bytes, fileName }],
    })
    const stored = await repo.reports.findById(report.id)
    const entry = stored?.exports.find((candidate) => candidate.format === format && candidate.bytes === bytes)
    if (!entry) throw new ApiError(500, 'VERIFICATION_FAILED', 'The export was not recorded on the report.')
    await recordAudit(repo, {
      user,
      intent: `Export report ${report.id} as ${format.toUpperCase()}`,
      actionId: 'export_report',
      actionLabel: 'Export report',
      workflowId: report.workflowId,
      params: { reportId: report.id, format },
      permission: { key: 'reports.export', granted: true },
      result: 'success',
      message: `Exported ${report.title} as ${format.toUpperCase()} (${bytes} bytes) and verified the entry.`,
      verification: 'passed',
    })

    const headers = {
      'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    }
    if (csv !== null) return c.body(csv, 200, headers)
    return c.body(pdfBytes?.buffer as ArrayBuffer, 200, headers)
  })

  app.get('/api/reports/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'reports.read')
    const report = await repo.reports.findById(c.req.param('id'))
    if (!report) throw notFound('That report does not exist.')
    return c.json({ report })
  })

  /* -------------------------------- Workflows ------------------------------- */

  async function loadWorkflow(c: Ctx, repo: Repo, user: SessionUser): Promise<Workflow> {
    const workflow = await repo.workflows.findById(c.req.param('id') ?? '')
    if (!workflow) throw notFound('That workflow does not exist.')
    if (!visibleWorkflows([workflow], user).length) throw forbidden('This workflow belongs to another user.')
    return workflow
  }

  app.get('/api/workflows', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'workflows.read')
    const status = (c.req.query('status') ?? '').trim()
    const search = (c.req.query('search') ?? '').trim().toLowerCase()
    let workflows = visibleWorkflows(await repo.workflows.list(), user)
    if (status) workflows = workflows.filter((workflow) => workflow.status === status)
    if (search) {
      workflows = workflows.filter((workflow) =>
        [workflow.request, workflow.interpretation.intent, workflow.id, workflow.createdBy.name]
          .join(' ')
          .toLowerCase()
          .includes(search),
      )
    }
    workflows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return c.json({ workflows: workflows.map(toWorkflowSummary) })
  })

  app.get('/api/workflows/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'workflows.read')
    return c.json({ workflow: await loadWorkflow(c, repo, user) })
  })

  app.post('/api/workflows/:id/retry', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'workflows.read')
    const workflow = await loadWorkflow(c, repo, user)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can retry this workflow.')
    return c.json({ workflow: await retryWorkflow(workflow, repo, user) })
  })

  app.post('/api/workflows/:id/cancel', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'workflows.read')
    const workflow = await loadWorkflow(c, repo, user)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can cancel this workflow.')
    return c.json({ workflow: await cancelWorkflow(workflow, repo, user) })
  })

  app.post('/api/workflows/:id/approve', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'workflows.read')
    const workflow = await loadWorkflow(c, repo, user)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can approve this workflow.')
    if (workflow.status !== 'awaiting_approval') throw conflict('This workflow is not waiting for approval.')
    const result = await executeIntent({
      text: workflow.request,
      user,
      repo,
      workflowId: workflow.id,
      confirmDestructive: true,
    })
    return c.json(result)
  })

  /* ---------------------------------- Audit --------------------------------- */

  app.get('/api/audit-logs', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'audit.read')
    const search = (c.req.query('search') ?? '').trim().toLowerCase()
    const result = (c.req.query('result') ?? '').trim()
    const from = (c.req.query('from') ?? '').trim()
    const to = (c.req.query('to') ?? '').trim()
    let entries: AuditEntry[] = visibleAudit(await repo.audit.list(), user)
    if (result) entries = entries.filter((entry) => entry.result === result)
    if (from) entries = entries.filter((entry) => entry.timestamp.slice(0, 10) >= from)
    if (to) entries = entries.filter((entry) => entry.timestamp.slice(0, 10) <= to)
    if (search) {
      entries = entries.filter((entry) =>
        [entry.intent, entry.actionLabel, entry.userEmail, entry.message, entry.actionId ?? '']
          .join(' ')
          .toLowerCase()
          .includes(search),
      )
    }
    entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    return c.json({ entries })
  })

  /* ------------------------------- Permissions ------------------------------ */

  app.get('/api/permissions', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'permissions.manage')
    return c.json({ matrix: await permissionMatrix(repo) })
  })

  app.put('/api/permissions/:id', async (c) => {
    const repo = await store(c)
    const user = await workspaceUser(repo)
    await guard(repo, user, 'permissions.manage')
    const body = await jsonBody(c)
    const role = str(body.role) as Role
    const allowed = body.allowed
    if (!['admin', 'manager', 'employee'].includes(role)) throw badRequest('Choose a valid role.')
    if (typeof allowed !== 'boolean') throw badRequest('“allowed” must be true or false.')
    const id = (c.req.param('id') ?? '').replace(/^perm_/, '')
    const definition = PERMISSIONS.find((permission) => permission.key.replace('.', '_') === id)
    if (!definition) throw notFound('That permission does not exist.')
    if (role === 'admin' && definition.key === 'permissions.manage' && !allowed) {
      throw conflict('Administrators must retain permissions.manage so someone can manage the matrix.')
    }
    const record = await repo.permissions.upsert(role, definition.key, allowed)
    const stored = await repo.permissions.find(role, definition.key)
    if (!stored || stored.allowed !== allowed) {
      throw new ApiError(500, 'VERIFICATION_FAILED', 'The permission change did not persist.')
    }
    await recordAudit(repo, {
      user,
      intent: `Set ${definition.key} for ${role} to ${allowed}`,
      actionId: 'permissions.manage',
      actionLabel: 'Change permission',
      workflowId: null,
      params: { role, permission: definition.key, allowed },
      permission: { key: 'permissions.manage', granted: true },
      result: 'success',
      message: `${definition.label} is now ${allowed ? 'allowed' : 'blocked'} for ${role}.`,
      verification: 'passed',
    })
    return c.json({ permission: record })
  })

  /* -------------------------------- Settings -------------------------------- */

  app.get('/api/settings/status', async (c) => {
    const repo = await store(c)
    await workspaceUser(repo)
    const ai = getAiConfig()
    const body: SettingsStatus = {
      ai: {
        configured: ai.configured,
        provider: ai.provider === 'none' ? 'Deterministic parser' : ai.provider,
        model: ai.model,
      },
      database: { driver: repo.driver, connected: true, detail: repo.detail },
    }
    return c.json(body)
  })

  app.get('/api/health', async (c) => {
    const repo = await store(c)
    return c.json({ ok: true, dataMode: repo.driver })
  })

  return app
}

export function jsonError(error: unknown): { body: unknown; status: number } {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message, details: error.details } },
    }
  }
  console.error('[api] unhandled error', error)
  return {
    status: 500,
    body: {
      error: { code: 'INTERNAL_ERROR', message: 'The server hit an unexpected error. Nothing was reported as successful.' },
    },
  }
}
