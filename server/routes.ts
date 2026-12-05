import { Router } from 'express'
import type { Request, RequestHandler, Response } from 'express'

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
} from '../shared/types'
import { PERMISSIONS } from '../shared/permissions'
import { getAiConfig } from './ai-config'
import { ApiError, badRequest, conflict, forbidden, notFound } from './errors'
import type { Repo } from './repo/types'
import { has, permissionMatrix, rolePermissions } from './services/permissions'
import { recordAudit } from './services/audit'
import { createPayment } from './services/payments'
import { buildOverview, toWorkflowSummary, visibleAudit, visibleWorkflows } from './services/summaries'
import { interpret } from './engine/intent'
import { buildPlan, isDestructive, planPermissions } from './engine/planner'
import { cancelWorkflow, executeIntent, retryWorkflow } from './engine/execute'
import {
  computePaymentReport,
  computeProductReport,
  computeSalesReport,
  formatDate,
  isValidDate,
  reportToCsv,
  generateId,
} from './reports/compute'
import { reportToPdf } from './reports/pdf'
export const router = Router()

/** The workspace runs without sign-in; every request acts as its owner. */
const WORKSPACE_USER_ID = 'usr_admin'

function repo(req: Request): Repo {
  return req.app.locals.repo as Repo
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function queryString(req: Request, name: string): string {
  const value = req.query[name]
  return typeof value === 'string' ? value.trim() : ''
}

function param(req: Request, name: string): string {
  const value = req.params[name]
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
}

function currentUser(res: Response): SessionUser {
  return res.locals.user as SessionUser
}

function asyncRoute(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next)
  }
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    const record = await repo(req).users.findById(WORKSPACE_USER_ID)
    if (!record) throw new ApiError(503, 'WORKSPACE_UNAVAILABLE', 'The workspace owner is missing from the data store. Re-seed and try again.')
    res.locals.user = { id: record.id, name: record.name, email: record.email, role: record.role } satisfies SessionUser
    next()
  } catch (error) {
    next(error)
  }
}

export function requirePermission(key: PermissionKey): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      try {
        const user = res.locals.user as SessionUser
        const granted = await rolePermissions(repo(req), user.role)
        if (!has(granted, key)) {
          await recordAudit(repo(req), {
            user,
            intent: `${req.method} ${req.originalUrl}`,
            actionId: key,
            actionLabel: 'Permission check',
            workflowId: null,
            result: 'denied',
            permission: { key, granted: false },
            message: `Blocked: ${key} is not granted to the ${user.role} role.`,
            verification: 'failed',
            error: 'PERMISSION_DENIED',
          })
          next(forbidden(`Your role does not include “${key}”. This attempt was recorded.`))
          return
        }
        next()
      } catch (error) {
        next(error)
      }
    })()
  }
}

/* --------------------------------- Workspace -------------------------------- */

router.get(
  '/auth/me',
  requireAuth,
  asyncRoute(async (_req, res) => {
    const user = currentUser(res)
    const permissions = [...(await rolePermissions(repo(_req), user.role))]
    const body: MeResponse = { user, permissions }
    res.json(body)
  }),
)

/* --------------------------------- Overview -------------------------------- */

router.get(
  '/overview',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const store = repo(req)
    const allWorkflows = await store.workflows.list()
    const allAudit = await store.audit.list()
    res.json(
      buildOverview(visibleWorkflows(allWorkflows, user), visibleAudit(allAudit, user), store),
    )
  }),
)

/* ------------------------------- Intent engine ------------------------------ */

router.post(
  '/intent/interpret',
  requireAuth,
  asyncRoute(async (req, res) => {
    const text = str(req.body?.text)
    if (text.length < 3) throw badRequest('Describe what you want to accomplish.')
    if (text.length > 2000) throw badRequest('Keep the intent under 2,000 characters.')
    const interpretation = await interpret(text, repo(req))
    res.json({ interpretation })
  }),
)

router.post(
  '/intent/plan',
  requireAuth,
  asyncRoute(async (req, res) => {
    const text = str(req.body?.text)
    if (text.length < 3) throw badRequest('Describe what you want to accomplish.')
    const user = currentUser(res)
    const store = repo(req)
    const interpretation = await interpret(text, store)

    if (interpretation.requiresClarification) {
      const body: PlanResponse = {
        interpretation,
        steps: [],
        permissions: [],
        requiresClarification: true,
        clarificationQuestion: interpretation.clarificationQuestion,
        blocked: false,
        destructive: false,
      }
      res.json(body)
      return
    }

    const steps = buildPlan(interpretation)
    const required = planPermissions(steps)
    const granted = await rolePermissions(store, user.role)
    const permissions = required.map((key) => ({ key, granted: has(granted, key) }))
    const body: PlanResponse = {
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
    res.json(body)
  }),
)

router.post(
  '/intent/execute',
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const workflowId = str(req.body?.workflowId)
    const text = str(req.body?.text)
    if (!workflowId && text.length < 3) throw badRequest('Describe what you want to accomplish.')
    const result = await executeIntent({
      text,
      user,
      repo: repo(req),
      confirmDestructive: Boolean(req.body?.confirmDestructive),
      simulateFailAt: str(req.body?.simulateFailAt) || null,
      workflowId: workflowId || null,
    })
    res.json(result)
  }),
)

/* --------------------------------- Products --------------------------------- */

function productInput(body: Record<string, unknown> | undefined): Partial<Product> {
  const input: Partial<Product> = {}
  const name = str(body?.name)
  const brand = str(body?.brand)
  const category = str(body?.category)
  const ram = str(body?.ram)
  const processor = str(body?.processor)
  const storage = str(body?.storage)
  const description = str(body?.description)
  const stockStatus = str(body?.stockStatus) as StockStatus
  const price = Number(body?.price)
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

router.get(
  '/products',
  requireAuth,
  requirePermission('products.read'),
  asyncRoute(async (req, res) => {
    const search = queryString(req, 'search').toLowerCase()
    const category = queryString(req, 'category').toLowerCase()
    const maxPrice = Number(queryString(req, 'maxPrice') || Number.NaN)
    const sort = queryString(req, 'sort')
    let products = await repo(req).products.list()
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
    res.json({ products })
  }),
)

router.get(
  '/products/compare',
  requireAuth,
  requirePermission('products.read'),
  asyncRoute(async (req, res) => {
    const ids = queryString(req, 'ids').split(',').map((id) => id.trim()).filter(Boolean)
    if (ids.length < 2) throw badRequest('Pick at least two products to compare.')
    const found = await repo(req).products.findByIds(ids)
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
    res.json({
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
  }),
)

router.get(
  '/products/:id',
  requireAuth,
  requirePermission('products.read'),
  asyncRoute(async (req, res) => {
    const product = await repo(req).products.findById(param(req, 'id'))
    if (!product) throw notFound('That product does not exist.')
    res.json({ product })
  }),
)

router.post(
  '/products',
  requireAuth,
  requirePermission('products.write'),
  asyncRoute(async (req, res) => {
    const input = productInput(req.body as Record<string, unknown>)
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
    await repo(req).products.create(product)
    const stored = await repo(req).products.findById(product.id)
    if (!stored) throw new ApiError(500, 'WRITE_FAILED', 'The product was written but could not be read back.')
    await recordAudit(repo(req), {
      user: currentUser(res),
      intent: `Create product ${product.name}`,
      actionId: 'create_product',
      actionLabel: 'Create product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.write', granted: true },
      message: `Created ${product.name} and verified the stored record.`,
      verification: 'passed',
    })
    res.status(201).json({ product: stored })
  }),
)

router.put(
  '/products/:id',
  requireAuth,
  requirePermission('products.write'),
  asyncRoute(async (req, res) => {
    const store = repo(req)
    const productId = param(req, 'id')
    const existing = await store.products.findById(productId)
    if (!existing) throw notFound('That product does not exist.')
    const input = productInput(req.body as Record<string, unknown>)
    if (!Object.keys(input).length) throw badRequest('Send at least one product field to update.')
    const updated = await store.products.update(productId, {
      ...input,
      updatedAt: new Date().toISOString(),
    })
    const stored = await store.products.findById(productId)
    const verified = Object.entries(input).every(
      ([key, value]) => (stored as unknown as Record<string, unknown>)?.[key] === value,
    )
    if (!verified) throw new ApiError(500, 'VERIFICATION_FAILED', 'The stored product did not match the update.')
    await recordAudit(store, {
      user: currentUser(res),
      intent: `Update product ${existing.name}`,
      actionId: 'update_product',
      actionLabel: 'Update product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.write', granted: true },
      message: `Updated ${existing.name}; fields verified after write.`,
      verification: 'passed',
    })
    res.json({ product: stored ?? updated })
  }),
)

router.delete(
  '/products/:id',
  requireAuth,
  requirePermission('products.delete'),
  asyncRoute(async (req, res) => {
    const store = repo(req)
    const productId = param(req, 'id')
    const existing = await store.products.findById(productId)
    if (!existing) throw notFound('That product does not exist.')
    await store.products.remove(productId)
    const stored = await store.products.findById(productId)
    if (stored) throw new ApiError(500, 'VERIFICATION_FAILED', 'The product is still readable after deletion.')
    await recordAudit(store, {
      user: currentUser(res),
      intent: `Delete product ${existing.name}`,
      actionId: 'delete_product',
      actionLabel: 'Delete product',
      workflowId: null,
      result: 'success',
      permission: { key: 'products.delete', granted: true },
      message: `Deleted ${existing.name}; the record is gone.`,
      verification: 'passed',
    })
    res.json({ deleted: true })
  }),
)

/* --------------------------------- Payments --------------------------------- */

router.get(
  '/payments',
  requireAuth,
  requirePermission('payments.read'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const status = queryString(req, 'status')
    const search = queryString(req, 'search').toLowerCase()
    const from = queryString(req, 'from')
    const to = queryString(req, 'to')
    if (from && !isValidDate(from)) throw badRequest('“from” must be YYYY-MM-DD.')
    if (to && !isValidDate(to)) throw badRequest('“to” must be YYYY-MM-DD.')
    let payments = await repo(req).payments.list()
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
    const scopedNote =
      user.role === 'employee' ? 'Showing only transactions assigned to you.' : null
    res.json({ payments, scopedNote })
  }),
)

router.post(
  '/payments',
  requireAuth,
  requirePermission('payments.write'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const payment = await createPayment(repo(req), user, (req.body ?? {}) as Record<string, unknown>)
    res.status(201).json({ payment })
  }),
)

async function findPayment(store: Repo, identifier: string): Promise<Payment | null> {
  return (await store.payments.findById(identifier)) ?? (await store.payments.findByTransactionId(identifier.toUpperCase()))
}

router.get(
  '/payments/:id/investigate',
  requireAuth,
  requirePermission('payments.investigate'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const store = repo(req)
    const payment = await findPayment(store, param(req, 'id'))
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
    await recordAudit(store, {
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
    res.json({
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
  }),
)

router.get(
  '/payments/:id',
  requireAuth,
  requirePermission('payments.read'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const payment = await findPayment(repo(req), param(req, 'id'))
    if (!payment) throw notFound('That transaction does not exist.')
    if (user.role === 'employee' && payment.assignedTo !== user.id) {
      throw forbidden('This transaction is outside the records assigned to you.')
    }
    res.json({ payment })
  }),
)

/* ---------------------------------- Reports --------------------------------- */

router.get(
  '/reports',
  requireAuth,
  requirePermission('reports.read'),
  asyncRoute(async (req, res) => {
    const reports = await repo(req).reports.list()
    reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    res.json({ reports })
  }),
)

router.post(
  '/reports/generate',
  requireAuth,
  requirePermission('reports.generate'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const store = repo(req)
    const type = str(req.body?.type)
    const start = str(req.body?.start)
    const end = str(req.body?.end)
    if (!['sales', 'payments', 'products'].includes(type)) throw badRequest('Choose sales, payments or products.')
    if (!isValidDate(start) || !isValidDate(end)) throw badRequest('Choose a valid start and end date.')
    if (start > end) throw badRequest('The start date must be before the end date.')

    let payments = await store.payments.list()
    if (user.role === 'employee') payments = payments.filter((payment) => payment.assignedTo === user.id)
    const products = await store.products.list()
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
    await store.reports.create(report)
    const stored = await store.reports.findById(report.id)
    const verified = Boolean(stored) && stored?.summary[0]?.value === computed.summary[0]?.value
    if (!verified) throw new ApiError(500, 'VERIFICATION_FAILED', 'The report was saved but its totals did not verify.')
    await recordAudit(store, {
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
    res.status(201).json({ report: stored })
  }),
)

router.get(
  '/reports/:id',
  requireAuth,
  requirePermission('reports.read'),
  asyncRoute(async (req, res) => {
    const report = await repo(req).reports.findById(param(req, 'id'))
    if (!report) throw notFound('That report does not exist.')
    res.json({ report })
  }),
)

router.get(
  '/reports/:id/export',
  requireAuth,
  requirePermission('reports.export'),
  asyncRoute(async (req, res) => {
    const store = repo(req)
    const report = await store.reports.findById(param(req, 'id'))
    if (!report) throw notFound('That report does not exist.')
    const format = queryString(req, 'format') || 'csv'
    if (format !== 'csv' && format !== 'pdf') throw badRequest('Choose csv or pdf.')
    const csv = format === 'csv' ? reportToCsv(report) : null
    const pdfBytes = format === 'csv' ? null : reportToPdf(report)
    const bytes = csv !== null ? Buffer.byteLength(csv, 'utf8') : (pdfBytes?.byteLength ?? 0)
    const fileName = `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`
    const now = new Date().toISOString()
    await store.reports.update(report.id, {
      exports: [...report.exports, { format, createdAt: now, bytes, fileName }],
    })
    const stored = await store.reports.findById(report.id)
    const entry = stored?.exports.find((candidate) => candidate.format === format && candidate.bytes === bytes)
    if (!entry) throw new ApiError(500, 'VERIFICATION_FAILED', 'The export was not recorded on the report.')
    await recordAudit(store, {
      user: currentUser(res),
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
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.send(csv !== null ? csv : Buffer.from(pdfBytes ?? new Uint8Array()))
  }),
)

/* -------------------------------- Workflows --------------------------------- */

router.get(
  '/workflows',
  requireAuth,
  requirePermission('workflows.read'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const status = queryString(req, 'status')
    const search = queryString(req, 'search').toLowerCase()
    let workflows = visibleWorkflows(await repo(req).workflows.list(), user)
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
    res.json({ workflows: workflows.map(toWorkflowSummary) })
  }),
)

async function loadWorkflow(req: Request, res: Response): Promise<Workflow> {
  const workflow = await repo(req).workflows.findById(param(req, 'id'))
  if (!workflow) throw notFound('That workflow does not exist.')
  const user = currentUser(res)
  const visible = visibleWorkflows([workflow], user).length > 0
  if (!visible) throw forbidden('This workflow belongs to another user.')
  return workflow
}

function canControl(workflow: Workflow, user: SessionUser): boolean {
  return workflow.createdBy.id === user.id || user.role === 'admin'
}

router.get(
  '/workflows/:id',
  requireAuth,
  requirePermission('workflows.read'),
  asyncRoute(async (req, res) => {
    const workflow = await loadWorkflow(req, res)
    res.json({ workflow })
  }),
)

router.post(
  '/workflows/:id/retry',
  requireAuth,
  requirePermission('workflows.read'),
  asyncRoute(async (req, res) => {
    const workflow = await loadWorkflow(req, res)
    const user = currentUser(res)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can retry this workflow.')
    const updated = await retryWorkflow(workflow, repo(req), user)
    res.json({ workflow: updated })
  }),
)

router.post(
  '/workflows/:id/cancel',
  requireAuth,
  requirePermission('workflows.read'),
  asyncRoute(async (req, res) => {
    const workflow = await loadWorkflow(req, res)
    const user = currentUser(res)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can cancel this workflow.')
    const updated = await cancelWorkflow(workflow, repo(req), user)
    res.json({ workflow: updated })
  }),
)

router.post(
  '/workflows/:id/approve',
  requireAuth,
  requirePermission('workflows.read'),
  asyncRoute(async (req, res) => {
    const workflow = await loadWorkflow(req, res)
    const user = currentUser(res)
    if (!canControl(workflow, user)) throw forbidden('Only the owner or an admin can approve this workflow.')
    if (workflow.status !== 'awaiting_approval') throw conflict('This workflow is not waiting for approval.')
    const result = await executeIntent({
      text: workflow.request,
      user,
      repo: repo(req),
      workflowId: workflow.id,
      confirmDestructive: true,
    })
    res.json(result)
  }),
)

/* ---------------------------------- Audit ----------------------------------- */

router.get(
  '/audit-logs',
  requireAuth,
  requirePermission('audit.read'),
  asyncRoute(async (req, res) => {
    const user = currentUser(res)
    const search = queryString(req, 'search').toLowerCase()
    const result = queryString(req, 'result')
    const from = queryString(req, 'from')
    const to = queryString(req, 'to')
    let entries: AuditEntry[] = visibleAudit(await repo(req).audit.list(), user)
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
    res.json({ entries })
  }),
)

/* -------------------------------- Permissions ------------------------------- */

router.get(
  '/permissions',
  requireAuth,
  requirePermission('permissions.manage'),
  asyncRoute(async (req, res) => {
    res.json({ matrix: await permissionMatrix(repo(req)) })
  }),
)

router.put(
  '/permissions/:id',
  requireAuth,
  requirePermission('permissions.manage'),
  asyncRoute(async (req, res) => {
    const role = str(req.body?.role) as Role
    const allowed = req.body?.allowed
    if (!['admin', 'manager', 'employee'].includes(role)) throw badRequest('Choose a valid role.')
    if (typeof allowed !== 'boolean') throw badRequest('“allowed” must be true or false.')
    const definition = PERMISSIONS.find(
      (permission) => permission.key.replace('.', '_') === param(req, 'id').replace(/^perm_/, ''),
    )
    if (!definition) throw notFound('That permission does not exist.')
    if (role === 'admin' && definition.key === 'permissions.manage' && !allowed) {
      throw conflict('Administrators must retain permissions.manage so someone can manage the matrix.')
    }
    const record = await repo(req).permissions.upsert(role, definition.key, allowed)
    const stored = await repo(req).permissions.find(role, definition.key)
    if (!stored || stored.allowed !== allowed) {
      throw new ApiError(500, 'VERIFICATION_FAILED', 'The permission change did not persist.')
    }
    await recordAudit(repo(req), {
      user: currentUser(res),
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
    res.json({ permission: record })
  }),
)

/* --------------------------------- Settings --------------------------------- */

router.get(
  '/settings/status',
  requireAuth,
  asyncRoute(async (req, res) => {
    const store = repo(req)
    const ai = getAiConfig()
    const body: SettingsStatus = {
      ai: {
        configured: ai.configured,
        provider: ai.provider === 'none' ? 'Deterministic parser' : ai.provider,
        model: ai.model,
      },
      database: {
        driver: store.driver,
        connected: true,
        detail: store.detail,
      },
    }
    res.json(body)
  }),
)

router.get('/health', (req, res) => {
  res.json({ ok: true, dataMode: repo(req).driver })
})
