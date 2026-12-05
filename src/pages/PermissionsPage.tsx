import { useState } from 'react'
import { Check, Lock, ShieldCheck, ShieldX } from 'lucide-react'

import type { PermissionKey, Role } from '@shared/types'
import { ROLE_LABELS, ROLE_SUMMARY, ROLES } from '@shared/permissions'
import { Badge, Card, ErrorState, PageHeader, Spinner, cx } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { useApi } from '../lib/useApi'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'

interface MatrixRow {
  id: string
  key: PermissionKey
  label: string
  group: string
  description: string
  roles: Record<Role, boolean>
}

export function PermissionsPage() {
  const { user } = useAuth()
  const toast = useToast()
  const { data, loading, error, reload, setData } = useApi<{ matrix: MatrixRow[] }>('/permissions')
  const [saving, setSaving] = useState<string | null>(null)
  const matrix = data?.matrix ?? []
  const groups = [...new Set(matrix.map((row) => row.group))]

  const toggle = async (row: MatrixRow, role: Role) => {
    if (row.key === 'permissions.manage' && role === 'admin' && row.roles.admin) {
      toast.push('info', 'Administrators must keep permissions.manage.')
      return
    }
    setSaving(`${row.key}:${role}`)
    try {
      const result = await api.put<{ permission: { allowed: boolean } }>(`/permissions/${row.id}`, {
        role,
        allowed: !row.roles[role],
      })
      setData({
        matrix: matrix.map((item) =>
          item.id === row.id ? { ...item, roles: { ...item.roles, [role]: result.permission.allowed } } : item,
        ),
      })
      toast.push('success', `${row.label} ${result.permission.allowed ? 'allowed' : 'blocked'} for ${role}.`)
    } catch (caught) {
      toast.push('error', caught instanceof ApiError ? caught.message : 'Could not update the permission.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Access control"
        title="Permissions"
        description="Role-based access control enforced on the server for every executable action. Changes apply immediately to new workflows."
        actions={
          <Badge tone="accent">
            <ShieldCheck size={11} />
            server-enforced
          </Badge>
        }
      />

      <div className="grid gap-3 md:grid-cols-3">
        {ROLES.map((role) => (
          <Card key={role} className="p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-ink">{ROLE_LABELS[role]}</p>
              {user?.role === role ? <Badge tone="accent">you</Badge> : null}
            </div>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{ROLE_SUMMARY[role]}</p>
          </Card>
        ))}
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      {loading && !data ? (
        <Card className="p-6">
          <Spinner label="Loading the permission matrix…" />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <h2 className="text-[13.5px] font-semibold text-ink">Permission matrix</h2>
              <p className="mt-0.5 text-[11px] text-muted">
                These switches change the database-backed matrix; the backend checks it before any action runs.
              </p>
            </div>
            <span className="flex items-center gap-1.5 text-[10.5px] text-faint">
              <Lock size={11} />
              admin-only surface
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr>
                  <th className="border-b border-line px-4 py-2.5 text-left text-[10.5px] font-medium uppercase tracking-[0.09em] text-faint">
                    Permission
                  </th>
                  {ROLES.map((role) => (
                    <th
                      key={role}
                      className="border-b border-line px-4 py-2.5 text-center text-[10.5px] font-medium uppercase tracking-[0.09em] text-faint"
                    >
                      {ROLE_LABELS[role]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((group) => (
                  <>
                    <tr key={`group-${group}`} className="bg-raised/70">
                      <td colSpan={4} className="border-b border-line px-4 py-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
                        {group}
                      </td>
                    </tr>
                    {matrix
                      .filter((row) => row.group === group)
                      .map((row) => (
                        <tr key={row.key} className="transition hover:bg-raised/40">
                          <td className="border-b border-line px-4 py-2.5">
                            <p className="text-[12.5px] font-medium text-ink">{row.label}</p>
                            <p className="mt-0.5 font-mono text-[9.5px] text-faint">{row.key}</p>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{row.description}</p>
                          </td>
                          {ROLES.map((role) => {
                            const allowed = row.roles[role]
                            const key = `${row.key}:${role}`
                            const locked = row.key === 'permissions.manage' && role === 'admin' && allowed
                            return (
                              <td key={role} className="border-b border-line px-4 py-2.5 text-center">
                                <button
                                  type="button"
                                  disabled={saving === key || locked}
                                  onClick={() => void toggle(row, role)}
                                  title={locked ? 'Administrators must retain permissions.manage' : undefined}
                                  className={cx(
                                    'inline-flex h-6 w-11 items-center rounded-full border p-0.5 transition disabled:cursor-not-allowed',
                                    allowed
                                      ? 'border-ok/40 bg-ok-soft'
                                      : 'border-line bg-canvas-2 hover:border-line-strong',
                                    saving === key && 'opacity-50',
                                  )}
                                  aria-label={`${row.label} for ${role}`}
                                  aria-pressed={allowed}
                                >
                                  <span
                                    className={cx(
                                      'flex size-4.5 items-center justify-center rounded-full transition',
                                      allowed ? 'translate-x-[18px] bg-ok text-[#07080c]' : 'translate-x-0 bg-line-strong text-transparent',
                                    )}
                                  >
                                    {allowed ? <Check size={10} strokeWidth={3} /> : null}
                                  </span>
                                </button>
                                <p className={cx('mt-1 text-[9.5px]', allowed ? 'text-ok' : 'text-faint')}>
                                  {allowed ? 'allowed' : 'blocked'}
                                </p>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                  </>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="flex flex-wrap items-start gap-2.5 border-line bg-surface p-4">
        <ShieldX size={15} className="mt-0.5 shrink-0 text-bad" />
        <p className="text-[11.5px] leading-relaxed text-muted">
          Frontend role checks are only a convenience. Every API route and every workflow step re-validates the stored
          permission matrix; denied attempts are written to the audit log and destructive actions always need explicit
          confirmation.
        </p>
      </Card>
    </div>
  )
}
