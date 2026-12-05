import type { Payment, Product, Report, Role, TableData } from '../../shared/types'

export function formatMoney(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

export function formatCompactMoney(value: number): string {
  if (value >= 10000000) return `₹${(value / 10000000).toFixed(2)} Cr`
  if (value >= 100000) return `₹${(value / 100000).toFixed(2)} L`
  if (value >= 1000) return `₹${(value / 1000).toFixed(1)}k`
  return formatMoney(value)
}

export function formatDate(iso: string, long = false): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`)
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: long ? 'long' : 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatRange(start: string, end: string): string {
  return `${formatDate(start)} – ${formatDate(end)}`
}

export function dayKey(iso: string): string {
  return iso.slice(0, 10)
}

/** Inclusive date-only range check. */
export function inRange(iso: string, start: string, end: string): boolean {
  const day = dayKey(iso)
  return day >= start && day <= end
}

export function daysBetween(start: string, end: string): string[] {
  const days: string[] = []
  const cursor = new Date(`${start}T00:00:00.000Z`)
  const last = new Date(`${end}T00:00:00.000Z`)
  while (cursor <= last && days.length < 62) {
    days.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return days
}

export function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
}

export interface ComputedReport {
  title: string
  summary: { label: string; value: string }[]
  chart: { label: string; value: number }[]
  table: TableData
}

function paidInRange(payments: Payment[], start: string, end: string): Payment[] {
  return payments.filter((p) => p.status === 'paid' && inRange(p.createdAt, start, end))
}

function productSales(payments: Payment[]) {
  const map = new Map<string, { id: string | null; name: string; units: number; revenue: number }>()
  for (const payment of payments) {
    const key = payment.productId ?? payment.transactionId
    const name = payment.productName ?? 'Unlinked payment'
    const row = map.get(key) ?? { id: payment.productId, name, units: 0, revenue: 0 }
    row.units += 1
    row.revenue += payment.amount
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue)
}

export function computeSalesReport(
  payments: Payment[],
  products: Product[],
  start: string,
  end: string,
): ComputedReport {
  const paid = paidInRange(payments, start, end)
  const failed = payments.filter((p) => p.status === 'failed' && inRange(p.createdAt, start, end))
  const refunded = payments.filter((p) => p.status === 'refunded' && inRange(p.createdAt, start, end))
  const revenue = paid.reduce((sum, p) => sum + p.amount, 0)
  const refundedValue = refunded.reduce((sum, p) => sum + p.amount, 0)
  const days = daysBetween(start, end)
  const chart = days.map((day) => ({
    label: formatDate(day),
    value: paid.filter((p) => dayKey(p.createdAt) === day).reduce((sum, p) => sum + p.amount, 0),
  }))
  const sales = productSales(paid)
  const totalUnits = sales.reduce((sum, s) => sum + s.units, 0)
  const catalog = new Map(products.map((p) => [p.id, p]))
  const table: TableData = {
    columns: ['Product', 'Units sold', 'Revenue', 'Share', 'Stock'],
    rows: sales.map((s) => [
      s.name,
      s.units,
      formatMoney(s.revenue),
      revenue ? `${Math.round((s.revenue / revenue) * 100)}%` : '0%',
      (s.id ? catalog.get(s.id)?.stockStatus : undefined)?.replaceAll('_', ' ') ?? 'unlinked',
    ]),
  }

  return {
    title: `Sales report · ${formatRange(start, end)}`,
    summary: [
      { label: 'Net revenue', value: formatMoney(revenue - refundedValue) },
      { label: 'Paid transactions', value: String(paid.length) },
      { label: 'Average payment', value: formatMoney(paid.length ? revenue / paid.length : 0) },
      { label: 'Failed attempts', value: String(failed.length) },
      { label: 'Refunds', value: formatMoney(refundedValue) },
      { label: 'Units sold', value: String(totalUnits) },
    ],
    chart,
    table,
  }
}

export function computePaymentReport(
  payments: Payment[],
  start: string,
  end: string,
): ComputedReport {
  const range = payments.filter((p) => inRange(p.createdAt, start, end))
  const paid = range.filter((p) => p.status === 'paid')
  const failed = range.filter((p) => p.status === 'failed')
  const pending = range.filter((p) => p.status === 'pending')
  const refunded = range.filter((p) => p.status === 'refunded')
  const collected = paid.reduce((sum, p) => sum + p.amount, 0)
  const failedValue = failed.reduce((sum, p) => sum + p.amount, 0)
  const failureRate = range.length ? (failed.length / range.length) * 100 : 0
  const days = daysBetween(start, end)
  const chart = days.map((day) => ({
    label: formatDate(day),
    value: range.filter((p) => dayKey(p.createdAt) === day).length,
  }))
  const table: TableData = {
    columns: ['Transaction', 'Customer', 'Amount', 'Reason', 'Date'],
    rows: failed.map((p) => [
      p.transactionId,
      p.customerName,
      formatMoney(p.amount),
      p.failureReason ?? 'No failure reason recorded',
      formatDate(p.createdAt),
    ]),
  }

  return {
    title: `Payment report · ${formatRange(start, end)}`,
    summary: [
      { label: 'Collected', value: formatMoney(collected) },
      { label: 'Transactions', value: String(range.length) },
      { label: 'Failed', value: `${failed.length} · ${formatMoney(failedValue)}` },
      { label: 'Failure rate', value: `${failureRate.toFixed(1)}%` },
      { label: 'Pending', value: String(pending.length) },
      { label: 'Refunded', value: String(refunded.length) },
    ],
    chart,
    table,
  }
}

export function computeProductReport(
  payments: Payment[],
  products: Product[],
  start: string,
  end: string,
): ComputedReport {
  const paid = paidInRange(payments, start, end)
  const sales = productSales(paid)
  const revenue = sales.reduce((sum, s) => sum + s.revenue, 0)
  const top = sales[0]
  const catalog = new Map(products.map((p) => [p.id, p]))
  const best = sales[0]
  const bestProduct = best?.id ? catalog.get(best.id) : undefined
  const chart = sales.slice(0, 8).map((s) => ({ label: s.name, value: s.revenue }))
  const table: TableData = {
    columns: ['Product', 'Units', 'Revenue', 'List price', 'Stock'],
    rows: sales.map((s) => {
      const product = s.id ? catalog.get(s.id) : undefined
      return [
        s.name,
        s.units,
        formatMoney(s.revenue),
        product ? formatMoney(product.price) : '—',
        product ? product.stockStatus.replaceAll('_', ' ') : 'unlinked',
      ]
    }),
  }

  return {
    title: `Product performance · ${formatRange(start, end)}`,
    summary: [
      { label: 'Revenue attributed', value: formatMoney(revenue) },
      { label: 'Products sold', value: String(sales.length) },
      { label: 'Units sold', value: String(sales.reduce((sum, s) => sum + s.units, 0)) },
      { label: 'Top performer', value: top ? top.name : 'No sales in range' },
      { label: 'Top performer stock', value: bestProduct ? bestProduct.stockStatus.replaceAll('_', ' ') : 'n/a' },
    ],
    chart,
    table,
  }
}

export function roleLabel(role: Role): string {
  return role === 'admin' ? 'Administrator' : role === 'manager' ? 'Manager' : 'Employee'
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
}

export function reportToCsv(report: Report): string {
  const escape = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`
  const lines: string[] = []
  lines.push(escape(report.title))
  lines.push(escape(`Range: ${report.range.start} to ${report.range.end}`))
  lines.push(escape(`Generated by ${report.generatedBy.name} (${report.generatedBy.role}) at ${report.createdAt}`))
  lines.push('')
  lines.push(['Metric', 'Value'].map(escape).join(','))
  for (const row of report.summary) lines.push([row.label, row.value].map(escape).join(','))
  lines.push('')
  lines.push(report.table.columns.map(escape).join(','))
  for (const row of report.table.rows) lines.push(row.map(escape).join(','))
  return `${lines.join('\n')}\n`
}
