import bcrypt from 'bcryptjs'

import { computePaymentReport, computeSalesReport } from './reports/compute'
import { SEED_AUDIT, SEED_PAYMENTS, SEED_PERMISSIONS, SEED_PRODUCTS, SEED_USERS, SEED_WORKFLOWS } from './seed-data'
import type { Report } from '../shared/types'
import type { Repo } from './repo/types'

export async function seedRepo(repo: Repo): Promise<void> {
  const counts = await repo.counts()
  if (counts.users > 0) return

  console.log('[seed] writing demo accounts, catalog, payments, reports and history')

  for (const user of SEED_USERS) {
    await repo.users.create({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      passwordHash: await bcrypt.hash(user.password, 10),
      createdAt: user.createdAt,
    })
  }

  for (const product of SEED_PRODUCTS) await repo.products.create(product)
  for (const payment of SEED_PAYMENTS) await repo.payments.create(payment)
  for (const permission of SEED_PERMISSIONS) {
    await repo.permissions.upsert(permission.role, permission.permission, permission.allowed)
  }

  const seededReports: Report[] = [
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

  for (const report of seededReports) await repo.reports.create(report)
  for (const workflow of SEED_WORKFLOWS) await repo.workflows.create(workflow)
  for (const entry of SEED_AUDIT) await repo.audit.create(entry)

  console.log(
    `[seed] ready: ${SEED_USERS.length} users, ${SEED_PRODUCTS.length} products, ${SEED_PAYMENTS.length} payments, ${SEED_WORKFLOWS.length} workflows`,
  )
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
