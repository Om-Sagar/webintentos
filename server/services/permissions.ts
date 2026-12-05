import { PERMISSIONS, defaultPermission } from '../../shared/permissions'
import type { PermissionKey, PermissionRecord, Role } from '../../shared/types'
import type { Repo } from '../repo/types'

export async function rolePermissions(repo: Repo, role: Role): Promise<Set<PermissionKey>> {
  const records = await repo.permissions.list()
  const forRole = new Map(records.filter((r) => r.role === role).map((r) => [r.permission, r.allowed]))
  const granted = PERMISSIONS.filter((definition) => forRole.get(definition.key) ?? definition.defaults[role])
  return new Set(granted.map((definition) => definition.key))
}

export function has(permissions: Set<PermissionKey>, key: PermissionKey): boolean {
  return permissions.has(key)
}

export interface MatrixRow {
  id: string
  key: PermissionKey
  label: string
  group: string
  description: string
  roles: Record<Role, boolean>
}

export async function permissionMatrix(repo: Repo): Promise<MatrixRow[]> {
  const records = await repo.permissions.list()
  return PERMISSIONS.map((definition) => {
    const roles: Record<Role, boolean> = {
      admin: defaultPermission('admin', definition.key),
      manager: defaultPermission('manager', definition.key),
      employee: defaultPermission('employee', definition.key),
    }
    for (const record of records.filter((r) => r.permission === definition.key)) {
      roles[record.role] = record.allowed
    }
    return {
      id: `perm_${definition.key.replace('.', '_')}`,
      key: definition.key,
      label: definition.label,
      group: definition.group,
      description: definition.description,
      roles,
    }
  })
}

export function recordsToMap(records: PermissionRecord[]): Map<string, boolean> {
  return new Map(records.map((record) => [`${record.role}:${record.permission}`, record.allowed]))
}
