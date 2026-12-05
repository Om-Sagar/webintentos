import bcrypt from 'bcryptjs'

import { computePaymentReport, computeSalesReport } from './reports/compute'
import { SEED_AUDIT, SEED_PAYMENTS, SEED_PERMISSIONS, SEED_PRODUCTS, SEED_USERS, SEED_WORKFLOWS } from './seed-data'
import type { AuditEntry, Payment, PermissionKey, Product, Report, Role, Workflow } from '../shared/types'
import type { Repo, UserRecord } from './repo/types'

const defaultHash = (plain: string) => bcrypt.hash(plain, 10)

export interface SeedOptions {
  /** Workers pass a no-op: sign-in is gone, so the stored hash is never checked. */
  hashPassword?: (plain: string) => Promise<string>
}

export interface SeedPayload {
  users: UserRecord[]
  products: Product[]
  payments: Payment[]
  permissions: { role: Role; permission: PermissionKey; allowed: boolean }[]
  reports: Report[]
  workflows: Workflow[]
  audit: AuditEntry[]
}

/**
 * Builds the demo workspace in memory so a driver can write it in one go.
 * The Node drivers replay it through the regular repository calls; the D1
 * driver writes it as a batched set of statements.
 */
export async function buildSeedPayload(options: SeedOptions = {}): Promise<SeedPayload> {
  const hash = options.hashPassword ?? defaultHash

  const users: UserRecord[] = []
  for (const user of SEED_USERS) {
    users.push({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      passwordHash: await hash(user.password),
      createdAt: user.createdAt,
    })
  }

  const reports: Report[] = [
    buildReport(
      'rpt_seed_sales_nov',
      'sales',
      computeSalesReport(SEED_PAYMENTS, SEED_PRODUCTS, '2026-11-01', '2026-11-30'),
      '2026-11-01',
      '2026-11-30',
      { id: 'usr_manager', name: 'Karan Shah', role: 'manager' },
      '2026-11-30T09:30:02.000Z',
      'wf_seed_sales_nov',
    ),
    buildReport(
      'rpt_seed_payments_oct',
      'payments',
      computePaymentReport(SEED_PAYMENTS, '2026-10-01', '2026-10-31'),
      '2026-10-01',
      '2026-10-31',
      { id: 'usr_manager', name: 'Karan Shah', role: 'manager' },
      '2026-11-01T10:14:22.000Z',
      null,
    ),
  ]

  return {
    users,
    products: [...SEED_PRODUCTS],
    payments: [...SEED_PAYMENTS],
    permissions: SEED_PERMISSIONS.map((permission) => ({
      role: permission.role,
      permission: permission.permission,
      allowed: permission.allowed,
    })),
    reports,
    workflows: [...SEED_WORKFLOWS],
    audit: [...SEED_AUDIT],
  }
}

export async function seedRepo(repo: Repo, options: SeedOptions = {}): Promise<void> {
  const counts = await repo.counts()
  if (counts.users > 0) return

  const payload = await buildSeedPayload(options)

  for (const user of payload.users) await repo.users.create(user)
  for (const product of payload.products) await repo.products.create(product)
  for (const payment of payload.payments) await repo.payments.create(payment)
  for (const permission of payload.permissions) {
    await repo.permissions.upsert(permission.role, permission.permission, permission.allowed)
  }
  for (const report of payload.reports) await repo.reports.create(report)
  for (const workflow of payload.workflows) await repo.workflows.create(workflow)
  for (const entry of payload.audit) await repo.audit.create(entry)
}

function buildReport(
  id: string,
  type: Report['type'],
  computed: ReturnType<typeof computeSalesReport>,
  start: string,
  end: string,
  generatedBy: Report['generatedBy'],
  createdAt: string,
  workflowId: string | null,
): Report {
  return {
    id,
    type,
    title: computed.title,
    range: { start, end },
    generatedBy,
    createdAt,
    workflowId,
    summary: computed.summary,
    chart: computed.chart,
    table: computed.table,
    exports: [],
  }
}
