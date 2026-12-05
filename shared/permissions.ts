import type { PermissionKey, Role } from './types'

export interface PermissionDefinition {
  key: PermissionKey
  label: string
  group: string
  description: string
  defaults: Record<Role, boolean>
}

/** The permission catalog. Stored in the database, editable from Permissions. */
export const PERMISSIONS: PermissionDefinition[] = [
  {
    key: 'products.read',
    label: 'View products',
    group: 'Products',
    description: 'Browse, search and compare catalog records.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'products.write',
    label: 'Manage products',
    group: 'Products',
    description: 'Create products and change price or stock.',
    defaults: { admin: true, manager: true, employee: false },
  },
  {
    key: 'products.delete',
    label: 'Delete products',
    group: 'Products',
    description: 'Permanently remove a product from the catalog.',
    defaults: { admin: true, manager: false, employee: false },
  },
  {
    key: 'payments.read',
    label: 'View payments',
    group: 'Payments',
    description: 'List and inspect transactions. Employees only see assigned payments.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'payments.write',
    label: 'Record payments',
    group: 'Payments',
    description: 'Add a transaction or import one from a CSV file.',
    defaults: { admin: true, manager: true, employee: false },
  },
  {
    key: 'payments.investigate',
    label: 'Investigate failures',
    group: 'Payments',
    description: 'Open the failure record of a declined transaction.',
    defaults: { admin: true, manager: true, employee: false },
  },
  {
    key: 'payments.delete',
    label: 'Delete payments',
    group: 'Payments',
    description: 'Destructive: erase transaction records. Requires confirmation.',
    defaults: { admin: true, manager: false, employee: false },
  },
  {
    key: 'reports.read',
    label: 'View reports',
    group: 'Reports',
    description: 'Open generated reports and their figures.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'reports.generate',
    label: 'Generate reports',
    group: 'Reports',
    description: 'Aggregate real records into a sales, payment or product report.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'reports.export',
    label: 'Export reports',
    group: 'Reports',
    description: 'Download a report as CSV or PDF.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'workflows.read',
    label: 'View workflow history',
    group: 'Platform',
    description: 'Read execution history. Employees only see their own workflows.',
    defaults: { admin: true, manager: true, employee: true },
  },
  {
    key: 'audit.read',
    label: 'Read audit logs',
    group: 'Platform',
    description: 'Inspect the append-only audit trail.',
    defaults: { admin: true, manager: false, employee: false },
  },
  {
    key: 'permissions.manage',
    label: 'Manage permissions',
    group: 'Platform',
    description: 'Change the role permission matrix.',
    defaults: { admin: true, manager: false, employee: false },
  },
]

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key)

export const ROLES: Role[] = ['admin', 'manager', 'employee']

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  employee: 'Employee',
}

export const ROLE_SUMMARY: Record<Role, string> = {
  admin: 'Full access to every record, workflow, report and the permission matrix.',
  manager: 'Runs workflows on products, payments and reports. Cannot change roles or delete payments.',
  employee: 'Searches products and works its own transactions and reports. No admin surfaces.',
}

export function defaultPermission(role: Role, key: PermissionKey): boolean {
  return PERMISSIONS.find((p) => p.key === key)?.defaults[role] ?? false
}

export function defaultRolePermissions(role: Role): PermissionKey[] {
  return PERMISSIONS.filter((p) => p.defaults[role]).map((p) => p.key)
}

export const DEMO_PASSWORDS: Record<Role, string> = {
  admin: 'Admin@2026',
  manager: 'Manager@2026',
  employee: 'Employee@2026',
}
