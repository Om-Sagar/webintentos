import type { Payment, PaymentMethod, PaymentStatus, SessionUser } from '../../shared/types'
import { ApiError, badRequest, conflict } from '../errors'
import { generateId } from '../reports/compute'
import type { Repo } from '../repo/types'
import { recordAudit } from './audit'

const METHODS: PaymentMethod[] = ['card', 'upi', 'netbanking', 'wallet']
const STATUSES: PaymentStatus[] = ['paid', 'failed', 'pending', 'refunded']

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isoDay(value: string): string | null {
  const day = value.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(new Date(`${day}T00:00:00.000Z`).getTime())
    ? day
    : null
}

function newTransactionId(): string {
  return `TXN${Math.floor(1000000 + Math.random() * 9000000)}`
}

/**
 * Records a transaction from the Payments module (a single entry or a CSV row).
 * Validation, verification and the audit entry live here so the Express and
 * Worker runtimes behave identically.
 */
export async function createPayment(
  repo: Repo,
  user: SessionUser,
  body: Record<string, unknown>,
): Promise<Payment> {
  const customerName = str(body.customerName)
  if (customerName.length < 2) throw badRequest('A customer name is required.')

  const amount = Number(body.amount)
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    throw badRequest('Amount must be a positive number.')
  }

  const method = (str(body.method) || 'card') as PaymentMethod
  if (!METHODS.includes(method)) throw badRequest('Choose card, upi, netbanking or wallet.')

  const status = (str(body.status) || 'paid') as PaymentStatus
  if (!STATUSES.includes(status)) throw badRequest('Choose paid, failed, pending or refunded.')

  const requestedId = str(body.transactionId).toUpperCase()
  if (requestedId && !/^[A-Z0-9_-]{3,32}$/.test(requestedId)) {
    throw badRequest('A transaction id may use letters, digits, dash and underscore.')
  }

  const requestedDate = str(body.createdAt) || str(body.date)
  let createdAt = new Date().toISOString()
  if (requestedDate) {
    const day = isoDay(requestedDate)
    if (!day) throw badRequest('Use a valid date (YYYY-MM-DD).')
    const parsed = new Date(requestedDate.length > 10 ? requestedDate : `${day}T09:00:00.000Z`)
    if (Number.isNaN(parsed.getTime())) throw badRequest('Use a valid date (YYYY-MM-DD).')
    createdAt = parsed.toISOString()
  }

  let transactionId = requestedId
  if (transactionId) {
    const existing = await repo.payments.findByTransactionId(transactionId)
    if (existing) throw conflict(`${transactionId} already exists in the ledger.`)
  } else {
    transactionId = newTransactionId()
    while (await repo.payments.findByTransactionId(transactionId)) transactionId = newTransactionId()
  }

  const requestedProduct = str(body.productName)
  let productId: string | null = null
  let productName: string | null = requestedProduct || null
  if (requestedProduct) {
    const products = await repo.products.list()
    const needle = requestedProduct.toLowerCase()
    const match =
      products.find((product) => product.name.toLowerCase() === needle) ??
      products.find((product) => product.name.toLowerCase().includes(needle))
    if (match) {
      productId = match.id
      productName = match.name
    }
  }

  const failureReason =
    status === 'failed'
      ? str(body.failureReason) || 'The gateway declined the transaction without a detailed reason.'
      : null

  const gatewayResponse =
    str(body.gatewayResponse) ||
    JSON.stringify({ status, amt: Math.round(amount), cur: 'INR', src: 'manual-entry' })

  const payment: Payment = {
    id: generateId('pay'),
    transactionId,
    customerId: str(body.customerId) || `cust_${transactionId.toLowerCase()}`,
    customerName,
    amount: Math.round(amount * 100) / 100,
    currency: 'INR',
    method,
    status,
    gatewayResponse,
    failureReason,
    createdAt,
    productId,
    productName,
    assignedTo: str(body.assignedTo) || (user.role === 'employee' ? user.id : null),
  }

  await repo.payments.create(payment)

  const stored = await repo.payments.findByTransactionId(payment.transactionId)
  if (!stored || stored.amount !== payment.amount || stored.status !== payment.status) {
    throw new ApiError(500, 'WRITE_FAILED', 'The payment was written but could not be read back unchanged.')
  }

  await recordAudit(repo, {
    user,
    intent: `Record payment ${payment.transactionId}`,
    actionId: 'record_payment',
    actionLabel: 'Record payment',
    workflowId: null,
    params: { transactionId: payment.transactionId, amount: payment.amount, status: payment.status },
    permission: { key: 'payments.write', granted: true },
    result: 'success',
    message: `Recorded ${payment.transactionId} for ${payment.customerName} and verified the stored transaction.`,
    verification: 'passed',
  })

  return stored
}
