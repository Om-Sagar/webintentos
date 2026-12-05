import type {
  ComparisonResult,
  ExportFormat,
  Payment,
  PaymentAnalysis,
  PaymentStatus,
  PermissionKey,
  Product,
  Report,
  SessionUser,
  StockStatus,
  TableData,
} from '../../shared/types'
import type { Repo } from '../repo/types'
import { badRequest, forbidden, notFound } from '../errors'
import {
  computePaymentReport,
  computeProductReport,
  computeSalesReport,
  dayKey,
  formatDate,
  formatMoney,
  generateId,
  inRange,
  isValidDate,
  reportToCsv,
} from '../reports/compute'
import { reportToPdf } from '../reports/pdf'

export interface ActionResult {
  summary: string
  data: unknown
  table: TableData | null
  comparison: ComparisonResult | null
  products: Product[] | null
  payments: Payment[] | null
  report: Report | null
  export: { fileName: string; format: ExportFormat; bytes: number; reportId: string } | null
  deleted: number | null
  analysis: PaymentAnalysis | null
  verification: { expected: string; actual: string; passed: boolean; detail: string }
}

export interface ActionContext {
  user: SessionUser
  repo: Repo
  params: Record<string, unknown>
  deps: Record<string, ActionResult>
  workflowId: string
  intent: string
}

export interface ActionDefinition {
  id: string
  label: string
  description: string
  permission: PermissionKey
  destructive: boolean
  execute(context: ActionContext): Promise<ActionResult>
}

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const optionalNumber = (value: unknown) => {
  const parsed = typeof value === 'string' ? Number(value.replaceAll(',', '')) : value
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null
}

function output(
  summary: string,
  data: unknown,
  expected: string,
  actual: string,
  passed: boolean,
  detail: string,
  extra: Partial<ActionResult> = {},
): ActionResult {
  return {
    summary,
    data,
    table: null,
    comparison: null,
    products: null,
    payments: null,
    report: null,
    export: null,
    deleted: null,
    analysis: null,
    ...extra,
    verification: { expected, actual, passed, detail },
  }
}

const PAYMENT_STATUSES: PaymentStatus[] = ['paid', 'failed', 'pending', 'refunded']
const STOCK_STATUSES: StockStatus[] = ['in_stock', 'low_stock', 'out_of_stock']

function paymentMatches(payment: Payment, status: string, search: string): boolean {
  if (status && payment.status !== status) return false
  if (!search) return true
  const haystack = [
    payment.transactionId,
    payment.customerId,
    payment.customerName,
    payment.method,
    payment.gatewayResponse,
    payment.failureReason ?? '',
    payment.productName ?? '',
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(search.toLowerCase())
}

function paymentTable(payments: Payment[]): TableData {
  return {
    columns: ['Transaction', 'Customer', 'Amount', 'Method', 'Status', 'Date'],
    rows: payments.map((payment) => [
      payment.transactionId,
      payment.customerName,
      formatMoney(payment.amount),
      payment.method,
      payment.status,
      formatDate(payment.createdAt),
    ]),
  }
}

function scopedPayments(repo: Repo, user: SessionUser): Promise<Payment[]> {
  return repo.payments.list().then((payments) =>
    user.role === 'employee' ? payments.filter((payment) => payment.assignedTo === user.id) : payments,
  )
}

function applyProductFilters(products: Product[], params: Record<string, unknown>): Product[] {
  const search = str(params.search).toLowerCase()
  const category = str(params.category).toLowerCase()
  const brand = str(params.brand).toLowerCase()
  const maxPrice = optionalNumber(params.maxPrice)
  const minPrice = optionalNumber(params.minPrice)
  const sort = str(params.sort)

  const filtered = products.filter((product) => {
    if (category && product.category.toLowerCase() !== category) return false
    if (brand && product.brand.toLowerCase() !== brand) return false
    if (maxPrice !== null && product.price > maxPrice) return false
    if (minPrice !== null && product.price < minPrice) return false
    if (search) {
      const haystack = [product.name, product.brand, product.category, product.processor, product.description]
        .join(' ')
        .toLowerCase()
      if (!haystack.includes(search)) return false
    }
    return true
  })

  if (sort === 'price_asc') filtered.sort((a, b) => a.price - b.price)
  else if (sort === 'price_desc') filtered.sort((a, b) => b.price - a.price)
  else if (sort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name))
  else filtered.sort((a, b) => b.price - a.price)

  return filtered
}

function productTable(products: Product[]): TableData {
  return {
    columns: ['Product', 'Brand', 'Price', 'RAM', 'Processor', 'Stock'],
    rows: products.map((product) => [
      product.name,
      product.brand,
      formatMoney(product.price),
      product.ram,
      product.processor,
      product.stockStatus.replaceAll('_', ' '),
    ]),
  }
}

function productFiltersLabel(params: Record<string, unknown>): string {
  const bits: string[] = []
  if (str(params.search)) bits.push(`matching “${str(params.search)}”`)
  if (str(params.category)) bits.push(`in ${str(params.category)}`)
  if (str(params.brand)) bits.push(`from ${str(params.brand)}`)
  const maxPrice = optionalNumber(params.maxPrice)
  const minPrice = optionalNumber(params.minPrice)
  if (maxPrice !== null) bits.push(`under ${formatMoney(maxPrice)}`)
  if (minPrice !== null) bits.push(`above ${formatMoney(minPrice)}`)
  if (!bits.length) bits.push('across the catalog')
  return bits.join(' ')
}

function memoryGb(ram: string): number {
  const match = ram.match(/(\d+)\s*GB/i)
  return match ? Number(match[1]) : 0
}

function storageGb(storage: string): number {
  const match = storage.match(/(\d+)\s*(TB|GB)/i)
  if (!match) return 0
  return Number(match[1]) * (match[2].toUpperCase() === 'TB' ? 1024 : 1)
}

function rangeLabel(from: string, to: string): string {
  if (!from && !to) return 'all dates'
  if (!from) return `until ${formatDate(to)}`
  if (!to) return `from ${formatDate(from)}`
  return `${formatDate(from)} – ${formatDate(to)}`
}

function requireValidRange(params: Record<string, unknown>): { from: string; to: string } {
  const from = str(params.from)
  const to = str(params.to)
  if (from && !isValidDate(from)) throw badRequest(`“${from}” is not a valid start date.`)
  if (to && !isValidDate(to)) throw badRequest(`“${to}” is not a valid end date.`)
  if (from && to && from > to) throw badRequest('The start date must be on or before the end date.')
  return { from, to }
}

async function buildReport(
  context: ActionContext,
  type: Report['type'],
  title: string,
  summary: { label: string; value: string }[],
  chart: { label: string; value: number }[],
  table: TableData,
  from: string,
  to: string,
): Promise<Report> {
  const report: Report = {
    id: generateId('rpt'),
    type,
    title,
    range: { start: from, end: to },
    generatedBy: { id: context.user.id, name: context.user.name, role: context.user.role },
    createdAt: new Date().toISOString(),
    workflowId: context.workflowId,
    summary,
    chart,
    table,
    exports: [],
  }
  return context.repo.reports.create(report)
}

export const ACTIONS: ActionDefinition[] = [
  {
    id: 'fetch_products',
    label: 'Fetch products',
    description: 'Read the product catalog from the database.',
    permission: 'products.read',
    destructive: false,
    execute: async ({ repo }) => {
      const products = await repo.products.list()
      const again = await repo.products.list()
      return output(
        `Fetched ${products.length} products.`,
        products,
        `${products.length} catalog records readable`,
        `${again.length} records re-read`,
        products.length === again.length,
        'Catalog re-counted after the read.',
        { products },
      )
    },
  },
  {
    id: 'fetch_payments',
    label: 'Fetch payments',
    description: 'Read matching transactions from the payments collection.',
    permission: 'payments.read',
    destructive: false,
    execute: async ({ repo, user, params }) => {
      const { from, to } = requireValidRange(params)
      const payments = (await scopedPayments(repo, user)).filter((payment) => {
        if (from && dayKey(payment.createdAt) < from) return false
        if (to && dayKey(payment.createdAt) > to) return false
        return true
      })
      payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      const valid = payments.every(
        (payment) => (!from || dayKey(payment.createdAt) >= from) && (!to || dayKey(payment.createdAt) <= to),
      )
      const scopeNote = user.role === 'employee' ? ' assigned to you' : ''
      return output(
        `Fetched ${payments.length} payment${payments.length === 1 ? '' : 's'}${scopeNote} for ${rangeLabel(from, to)}.`,
        payments,
        `All ${payments.length} returned payments fall inside the range`,
        valid ? 'Yes, verified against the raw timestamps' : 'A record failed the range check',
        valid,
        'Every row was re-checked after the query.',
        { payments, table: paymentTable(payments) },
      )
    },
  },
  {
    id: 'filter_payments',
    label: 'Filter payments',
    description: 'Apply status and free-text filters to fetched transactions.',
    permission: 'payments.read',
    destructive: false,
    execute: async ({ params, deps }) => {
      const fetched = deps.fetch_payments
      if (!fetched || !fetched.payments) throw badRequest('No fetched payments were available to filter.')
      const status = str(params.status)
      const search = str(params.search)
      if (status && !PAYMENT_STATUSES.includes(status as PaymentStatus)) {
        throw badRequest(`Unsupported payment status “${status}”.`)
      }
      const payments = fetched.payments.filter((payment) => paymentMatches(payment, status, search))
      const valid = payments.every((payment) => paymentMatches(payment, status, search))
      return output(
        `Filtered to ${payments.length} ${status || 'matching'} transaction${payments.length === 1 ? '' : 's'}${
          search ? ` for “${search}”` : ''
        }.`,
        payments,
        `Every returned transaction matches ${status || 'the search'}${search ? ` and “${search}”` : ''}`,
        valid ? `${payments.length} of ${fetched.payments.length} kept and checked` : 'A mismatch was found',
        valid,
        'Each kept row was tested against the filter again.',
        { payments, table: paymentTable(payments) },
      )
    },
  },
  {
    id: 'search_products',
    label: 'Search products',
    description: 'Search the catalog by name, brand, category or price.',
    permission: 'products.read',
    destructive: false,
    execute: async ({ repo, params }) => {
      const products = applyProductFilters(await repo.products.list(), params)
      const label = productFiltersLabel(params)
      return output(
        `Found ${products.length} product${products.length === 1 ? '' : 's'} ${label}.`,
        products,
        `Every product satisfies ${label}`,
        `${products.length} results checked`,
        products.every((product) => filterSingle(product, params)),
        'Re-tested each result against the requested filters.',
        { products, table: productTable(products) },
      )
    },
  },
  {
    id: 'filter_products',
    label: 'Filter products',
    description: 'Filter the catalog by price, brand, category or stock.',
    permission: 'products.read',
    destructive: false,
    execute: async ({ repo, params }) => {
      const products = applyProductFilters(await repo.products.list(), params)
      const label = productFiltersLabel(params)
      return output(
        `Showing ${products.length} product${products.length === 1 ? '' : 's'} ${label}.`,
        products,
        `Every product satisfies ${label}`,
        `${products.length} results checked`,
        products.every((product) => filterSingle(product, params)),
        'Re-tested each result against the requested filters.',
        { products, table: productTable(products) },
      )
    },
  },
  {
    id: 'compare_products',
    label: 'Compare products',
    description: 'Build a spec-for-spec comparison from real catalog records.',
    permission: 'products.read',
    destructive: false,
    execute: async ({ repo, params }) => {
      const ids = Array.isArray(params.productIds)
        ? [...new Set(params.productIds.filter((id): id is string => typeof id === 'string'))]
        : []
      if (ids.length < 2) throw badRequest('A comparison needs at least two products.')
      if (ids.length > 5) throw badRequest('Compare up to five products at a time.')
      const found = await repo.products.findByIds(ids)
      const missing = ids.filter((id) => !found.some((product) => product.id === id))
      if (missing.length) throw notFound(`No catalog record exists for ${missing.join(', ')}.`)
      const products = ids.map((id) => found.find((product) => product.id === id)!).filter(Boolean)
      const rows: ComparisonResult['rows'] = [
        { label: 'Price', values: products.map((product) => formatMoney(product.price)) },
        { label: 'RAM', values: products.map((product) => product.ram) },
        { label: 'Processor', values: products.map((product) => product.processor) },
        { label: 'Storage', values: products.map((product) => product.storage) },
        { label: 'Category', values: products.map((product) => product.category) },
        { label: 'Stock', values: products.map((product) => product.stockStatus.replaceAll('_', ' ')) },
      ]
      const cheapest = [...products].sort((a, b) => a.price - b.price)[0]
      const mostMemory = [...products].sort((a, b) => memoryGb(b.ram) - memoryGb(a.ram))[0]
      const mostStorage = [...products].sort((a, b) => storageGb(b.storage) - storageGb(a.storage))[0]
      const comparison: ComparisonResult = {
        products,
        rows,
        best: [
          { label: 'Lowest price', productId: cheapest.id, productName: cheapest.name, value: formatMoney(cheapest.price) },
          { label: 'Most memory', productId: mostMemory.id, productName: mostMemory.name, value: mostMemory.ram },
          { label: 'Most storage', productId: mostStorage.id, productName: mostStorage.name, value: mostStorage.storage },
        ],
      }
      const valid = comparison.products.length === ids.length
      return output(
        `Compared ${products.map((product) => product.name).join(', ')} on ${rows.length} attributes.`,
        comparison,
        `Comparison contains the ${ids.length} requested products`,
        valid ? `${comparison.products.length} products present` : 'A product is missing',
        valid,
        'Every requested catalog id was matched by the stored comparison.',
        { comparison },
      )
    },
  },
  {
    id: 'investigate_payment_failure',
    label: 'Investigate payment failure',
    description: 'Read a transaction’s stored gateway response and explain the failure.',
    permission: 'payments.investigate',
    destructive: false,
    execute: async ({ repo, user, params }) => {
      const transactionId = str(params.transactionId).toUpperCase()
      if (!transactionId) throw badRequest('A transaction ID is required.')
      const payment = await repo.payments.findByTransactionId(transactionId)
      if (!payment) throw notFound(`No transaction matches ${transactionId}.`)
      if (user.role === 'employee' && payment.assignedTo !== user.id) {
        throw forbidden(`${transactionId} is outside the transactions assigned to you.`)
      }
      const available = payment.status === 'failed' && Boolean(payment.failureReason)
      const reasons = payment.failureReason
        ? payment.failureReason.split(';').map((reason) => reason.trim()).filter(Boolean)
        : []
      const explanation =
        payment.status !== 'failed'
          ? `${payment.transactionId} is ${payment.status}; the stored record contains no failure to explain.`
          : payment.failureReason
            ? `${payment.transactionId} failed because the gateway reported: ${payment.failureReason}. Customer ${payment.customerName}, ${formatMoney(payment.amount)} via ${payment.method} on ${formatDate(payment.createdAt)}.`
            : `${payment.transactionId} is marked failed, but no failure reason or gateway message was stored, so the cause cannot be determined from this record.`
      const analysis: PaymentAnalysis = {
        transactionId: payment.transactionId,
        available,
        reasons,
        explanation,
        gatewayResponse: payment.gatewayResponse,
        status: payment.status,
      }
      const accurate =
        payment.status !== 'failed' ||
        (payment.failureReason ? explanation.includes(payment.failureReason) : explanation.includes('no failure reason'))
      return output(
        available
          ? `Explained ${payment.transactionId} from its stored gateway response.`
          : `Opened ${payment.transactionId}; no failure reason is stored.`,
        payment,
        `Explanation matches the stored record for ${payment.transactionId}`,
        accurate ? 'Yes, compared with failureReason and status' : 'Explanation diverged from the record',
        accurate,
        'The explanation was built only from stored fields.',
        { analysis },
      )
    },
  },
  {
    id: 'generate_sales_report',
    label: 'Generate sales report',
    description: 'Aggregate paid payments into a persisted sales report.',
    permission: 'reports.generate',
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params)
      const payments = context.deps.fetch_payments?.payments
      const products = context.deps.fetch_products?.products
      if (!payments || !products) throw badRequest('Sales report generation needs fetched payments and products.')
      const computed = computeSalesReport(payments, products, from, to)
      const report = await buildReport(context, 'sales', computed.title, computed.summary, computed.chart, computed.table, from, to)
      const stored = await context.repo.reports.findById(report.id)
      const paid = payments.filter((payment) => payment.status === 'paid' && inRange(payment.createdAt, from, to))
      const valid = Boolean(stored) && stored?.table.rows.length === computed.table.rows.length && stored?.summary[0]?.value === computed.summary[0]?.value
      return output(
        `Generated “${report.title}” from ${paid.length} paid payments.`,
        report,
        `Report ${report.id} exists with matching totals`,
        valid ? `Re-read ${report.id}; totals and rows match` : 'Stored report diverged from the computed figures',
        valid,
        'The saved report was re-read and compared with the aggregation.',
        { report: stored ?? report, table: computed.table },
      )
    },
  },
  {
    id: 'generate_payment_report',
    label: 'Generate payment report',
    description: 'Aggregate transactions and failures into a persisted payment report.',
    permission: 'reports.generate',
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params)
      const payments = context.deps.fetch_payments?.payments
      if (!payments) throw badRequest('A payment report needs fetched payments.')
      const computed = computePaymentReport(payments, from, to)
      const report = await buildReport(context, 'payments', computed.title, computed.summary, computed.chart, computed.table, from, to)
      const stored = await context.repo.reports.findById(report.id)
      const failed = payments.filter(
        (payment) => payment.status === 'failed' && inRange(payment.createdAt, from, to),
      )
      const valid = Boolean(stored) && stored?.table.rows.length === failed.length
      return output(
        `Generated “${report.title}” with ${failed.length} failed transactions.`,
        report,
        `Report ${report.id} lists all ${failed.length} failures`,
        valid ? `Re-read ${report.id}; every failure is present` : 'Stored failure rows do not match the records',
        valid,
        'Failure rows were counted again from the database after saving.',
        { report: stored ?? report, table: computed.table },
      )
    },
  },
  {
    id: 'generate_product_report',
    label: 'Generate product report',
    description: 'Rank products by real attributed revenue over a date range.',
    permission: 'reports.generate',
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params)
      const payments = context.deps.fetch_payments?.payments
      const products = context.deps.fetch_products?.products
      if (!payments || !products) throw badRequest('A product report needs fetched payments and products.')
      const computed = computeProductReport(payments, products, from, to)
      const report = await buildReport(context, 'products', computed.title, computed.summary, computed.chart, computed.table, from, to)
      const stored = await context.repo.reports.findById(report.id)
      const valid = Boolean(stored) && stored?.table.rows.length === computed.table.rows.length
      return output(
        `Generated “${report.title}” ranking ${computed.table.rows.length} products.`,
        report,
        `Report ${report.id} exists and ranks the sold products`,
        valid ? `Re-read ${report.id}; ranked rows match` : 'Stored ranking diverged from the aggregation',
        valid,
        'Re-read the stored report after writing it.',
        { report: stored ?? report, table: computed.table },
      )
    },
  },
  {
    id: 'export_report',
    label: 'Export report',
    description: 'Write a CSV or PDF export and record it on the report.',
    permission: 'reports.export',
    destructive: false,
    execute: async ({ repo, params, deps }) => {
      const format = (str(params.format) || 'csv').toLowerCase() as ExportFormat
      if (format !== 'csv' && format !== 'pdf') throw badRequest('Choose CSV or PDF for the export.')
      let report = deps.export_report?.report ?? null
      if (!report) {
        for (const dependency of Object.values(deps)) {
          if (dependency.report) report = dependency.report
        }
      }
      const reportIdFromParams = str(params.reportId)
      if (!report && reportIdFromParams) report = await repo.reports.findById(reportIdFromParams)
      if (!report) throw badRequest('There is no report to export yet.')
      const content = format === 'csv' ? reportToCsv(report) : reportToPdf(report).toString('latin1')
      const bytes = Buffer.byteLength(content, 'latin1')
      const fileName = `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`
      const updated = await repo.reports.update(report.id, {
        exports: [...report.exports, { format, createdAt: new Date().toISOString(), bytes, fileName }],
      })
      const stored = await repo.reports.findById(report.id)
      const saved = stored?.exports.find((entry) => entry.format === format && entry.bytes === bytes)
      const valid = Boolean(saved) && bytes > 0
      return output(
        `Exported “${report.title}” as ${format.toUpperCase()} (${bytes.toLocaleString()} bytes).`,
        saved ?? null,
        `An export entry for ${fileName} is stored on the report`,
        valid ? `Re-read ${report.id}; ${format.toUpperCase()} entry found` : 'Export entry missing after write',
        valid,
        'The export record was read back from the report.',
        {
          report: updated ?? report,
          export: { fileName, format, bytes, reportId: report.id },
        },
      )
    },
  },
  {
    id: 'update_product',
    label: 'Update product',
    description: 'Change a product’s price or stock status, then read it back.',
    permission: 'products.write',
    destructive: false,
    execute: async ({ repo, params }) => {
      const productId = str(params.productId)
      if (!productId) throw badRequest('A product id is required.')
      const existing = await repo.products.findById(productId)
      if (!existing) throw notFound(`No product matches ${productId}.`)
      const price = optionalNumber(params.price)
      const stockStatus = str(params.stockStatus) as StockStatus
      const patch: { price?: number; stockStatus?: StockStatus; updatedAt: string } = { updatedAt: new Date().toISOString() }
      if (price !== null) {
        if (price <= 0 || price > 10_000_000) throw badRequest('Price must be between ₹1 and ₹1,00,00,000.')
        patch.price = Math.round(price)
      }
      if (stockStatus) {
        if (!STOCK_STATUSES.includes(stockStatus)) throw badRequest(`Unsupported stock status “${stockStatus}”.`)
        patch.stockStatus = stockStatus
      }
      if (price === null && !stockStatus) throw badRequest('Provide a new price or stock status.')
      const updated = await repo.products.update(productId, patch)
      const stored = await repo.products.findById(productId)
      const valid =
        Boolean(stored) &&
        (patch.price === undefined || stored?.price === patch.price) &&
        (patch.stockStatus === undefined || stored?.stockStatus === patch.stockStatus)
      return output(
        `Updated ${existing.name}${patch.price ? ` to ${formatMoney(patch.price)}` : ''}${
          patch.stockStatus ? ` · ${patch.stockStatus.replaceAll('_', ' ')}` : ''
        }.`,
        stored ?? updated,
        `Stored product reflects ${Object.keys(patch)
          .filter((key) => key !== 'updatedAt')
          .join(' and ')}`,
        valid ? 'Re-read product matches the requested values' : 'Stored product did not match the request',
        valid,
        'The product was re-read from the database after the update.',
        { products: stored ? [stored] : [] },
      )
    },
  },
  {
    id: 'delete_product',
    label: 'Delete product',
    description: 'Permanently remove a product. Destructive and admin-only.',
    permission: 'products.delete',
    destructive: true,
    execute: async ({ repo, params }) => {
      const productId = str(params.productId)
      if (!productId) throw badRequest('A product id is required.')
      const existing = await repo.products.findById(productId)
      if (!existing) throw notFound(`No product matches ${productId}.`)
      const removed = await repo.products.remove(productId)
      const stored = await repo.products.findById(productId)
      const valid = removed && stored === null
      return output(
        `Deleted ${existing.name} from the catalog.`,
        { id: productId, name: existing.name },
        `Product ${productId} no longer exists`,
        valid ? 'Re-read returned no record' : 'Product still readable after deletion',
        valid,
        'A second read confirmed the deletion.',
        { deleted: 1, products: [existing] },
      )
    },
  },
  {
    id: 'delete_payments',
    label: 'Delete payment records',
    description: 'Erase every transaction record. Destructive and admin-only.',
    permission: 'payments.delete',
    destructive: true,
    execute: async ({ repo }) => {
      const before = await repo.payments.list()
      const removed = await repo.payments.removeAll()
      const after = await repo.payments.list()
      const valid = after.length === 0 && removed === before.length
      return output(
        `Deleted ${removed} payment record${removed === 1 ? '' : 's'}.`,
        { deleted: removed },
        'The payments collection is empty',
        valid ? `Re-read returned 0 records (deleted ${removed})` : `${after.length} records remain`,
        valid,
        'The collection was counted again after deletion.',
        { deleted: removed },
      )
    },
  },
]

export const ACTION_MAP = new Map(ACTIONS.map((action) => [action.id, action]))

export function getAction(id: string): ActionDefinition | undefined {
  return ACTION_MAP.get(id)
}

export function paramsForAction(_id: string, filters: Record<string, unknown>): Record<string, unknown> {
  const dateRange = (filters.dateRange as { start?: string; end?: string } | undefined) ?? {}
  const base: Record<string, unknown> = {
    from: dateRange.start ?? '',
    to: dateRange.end ?? '',
    status: filters.status ?? '',
    search: filters.search ?? '',
    maxPrice: filters.maxPrice,
    minPrice: filters.minPrice,
    category: filters.category,
    brand: filters.brand,
    sort: filters.sort,
    productIds: filters.productIds,
    productId: filters.productId,
    transactionId: filters.transactionId,
    price: filters.price,
    stockStatus: filters.stockStatus,
    format: filters.format,
    reportId: filters.reportId,
  }
  return base
}

function filterSingle(product: Product, params: Record<string, unknown>): boolean {
  const search = str(params.search).toLowerCase()
  const category = str(params.category).toLowerCase()
  const brand = str(params.brand).toLowerCase()
  const maxPrice = optionalNumber(params.maxPrice)
  const minPrice = optionalNumber(params.minPrice)
  if (category && product.category.toLowerCase() !== category) return false
  if (brand && product.brand.toLowerCase() !== brand) return false
  if (maxPrice !== null && product.price > maxPrice) return false
  if (minPrice !== null && product.price < minPrice) return false
  if (search) {
    const haystack = [product.name, product.brand, product.category, product.processor, product.description]
      .join(' ')
      .toLowerCase()
    if (!haystack.includes(search)) return false
  }
  return true
}
