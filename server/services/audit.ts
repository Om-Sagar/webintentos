import type { AuditEntry, AuditResult, PermissionKey, SessionUser, VerificationStatus } from '../../shared/types'
import type { Repo } from '../repo/types'

export interface AuditInput {
  user: SessionUser
  intent: string
  actionId: string | null
  actionLabel: string
  workflowId: string | null
  params?: Record<string, unknown>
  permission?: { key: PermissionKey | null; granted: boolean } | null
  result: AuditResult
  message: string
  verification?: VerificationStatus
  error?: string | null
}

export async function recordAudit(repo: Repo, input: AuditInput): Promise<AuditEntry> {
  const entry: AuditEntry = {
    id: `aud_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`,
    timestamp: new Date().toISOString(),
    userId: input.user.id,
    userEmail: input.user.email,
    role: input.user.role,
    intent: input.intent,
    actionId: input.actionId,
    actionLabel: input.actionLabel,
    workflowId: input.workflowId,
    params: input.params ?? {},
    permission: input.permission ?? null,
    result: input.result,
    message: input.message,
    verification: input.verification ?? 'not_run',
    error: input.error ?? null,
  }
  await repo.audit.create(entry)
  return entry
}
