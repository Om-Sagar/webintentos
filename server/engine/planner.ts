import type { IntentInterpretation, PermissionKey, PlanStep } from '../../shared/types'
import { getAction } from './actions'

const ORDER = [
  'fetch_payments',
  'fetch_products',
  'filter_payments',
  'search_products',
  'filter_products',
  'compare_products',
  'investigate_payment_failure',
  'generate_sales_report',
  'generate_payment_report',
  'generate_product_report',
  'export_report',
  'update_product',
  'delete_product',
  'delete_payments',
]

const GENERATORS = ['generate_sales_report', 'generate_payment_report', 'generate_product_report']

export function buildPlan(interpretation: IntentInterpretation): PlanStep[] {
  const ids = new Set(interpretation.requiredActions.filter((id) => getAction(id)))

  if (ids.has('generate_sales_report') || ids.has('generate_product_report')) {
    ids.add('fetch_payments')
    ids.add('fetch_products')
  }
  if (ids.has('generate_payment_report')) ids.add('fetch_payments')
  if (ids.has('filter_payments')) ids.add('fetch_payments')
  if (ids.has('export_report') && !GENERATORS.some((id) => ids.has(id))) {
    // An export needs a source report; the generator is chosen from the intent.
    const generator = interpretation.intent.includes('payment')
      ? 'generate_payment_report'
      : interpretation.intent.includes('product')
        ? 'generate_product_report'
        : 'generate_sales_report'
    ids.add(generator)
    ids.add('fetch_payments')
    if (generator !== 'generate_payment_report') ids.add('fetch_products')
  }

  const actions = [...ids].sort((a, b) => {
    const aIndex = ORDER.indexOf(a)
    const bIndex = ORDER.indexOf(b)
    return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex)
  })

  const steps: PlanStep[] = [
    {
      id: 'permission',
      label: 'Validate permissions',
      description: 'The backend checks every required permission for your role before any data is read.',
      kind: 'permission',
      actionId: null,
      dependsOn: [],
      permission: null,
      destructive: false,
    },
  ]

  for (const id of actions) {
    const action = getAction(id)
    if (!action) continue
    const dependsOn = ['permission']
    if (id === 'filter_payments') dependsOn.push('fetch_payments')
    if (id === 'generate_sales_report' || id === 'generate_product_report') {
      dependsOn.push('fetch_payments', 'fetch_products')
    }
    if (id === 'generate_payment_report' && ids.has('filter_payments')) dependsOn.push('filter_payments')
    if (id === 'export_report') {
      const generator = actions.find((actionId) => GENERATORS.includes(actionId))
      if (generator) dependsOn.push(generator)
    }
    steps.push({
      id,
      label: action.label,
      description: action.description,
      kind: 'action',
      actionId: id,
      dependsOn,
      permission: action.permission,
      destructive: action.destructive,
    })
  }

  const actionIds = steps.filter((step) => step.kind === 'action').map((step) => step.id)

  steps.push({
    id: 'verify',
    label: 'Verify final state',
    description: 'Re-read the affected records and compare them with the expected result.',
    kind: 'verify',
    actionId: null,
    dependsOn: actionIds,
    permission: null,
    destructive: false,
  })
  steps.push({
    id: 'audit',
    label: 'Save execution history',
    description: 'Append the verified execution to the audit trail.',
    kind: 'audit',
    actionId: null,
    dependsOn: ['verify'],
    permission: null,
    destructive: false,
  })

  return steps
}

export function planPermissions(steps: PlanStep[]): PermissionKey[] {
  return [
    ...new Set(
      steps
        .map((step) => step.permission)
        .filter((permission): permission is PermissionKey => Boolean(permission)),
    ),
  ]
}

export function isDestructive(steps: PlanStep[]): boolean {
  return steps.some((step) => step.destructive)
}
