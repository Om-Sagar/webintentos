import type {
  AuditEntry,
  Overview,
  Role,
  VerificationStatus,
  Workflow,
  WorkflowStatus,
  WorkflowSummary,
} from '../../shared/types'
import { getAiConfig } from '../ai-config'
import type { Repo } from '../repo/types'

export function toWorkflowSummary(workflow: Workflow): WorkflowSummary {
  return {
    id: workflow.id,
    request: workflow.request,
    intent: workflow.interpretation.intent,
    status: workflow.status,
    createdBy: {
      name: workflow.createdBy.name,
      email: workflow.createdBy.email,
      role: workflow.createdBy.role,
    },
    createdAt: workflow.createdAt,
    durationMs: workflow.durationMs,
    stepCount: workflow.steps.length,
    completedSteps: workflow.steps.filter((step) => step.status === 'completed').length,
    verification: workflow.verification.status,
    error: workflow.error?.message ?? null,
  }
}

export function visibleWorkflows(workflows: Workflow[], user: { id: string; role: Role }): Workflow[] {
  return user.role === 'admin' || user.role === 'manager'
    ? workflows
    : workflows.filter((workflow) => workflow.createdBy.id === user.id)
}

export function visibleAudit(entries: AuditEntry[], user: { id: string; role: Role }): AuditEntry[] {
  return user.role === 'admin' ? entries : entries.filter((entry) => entry.userId === user.id)
}

function dayLabel(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function buildOverview(workflows: Workflow[], audit: AuditEntry[], repo: Repo): Overview {
  const ai = getAiConfig()
  const completed = workflows.filter((workflow) => workflow.status === 'completed')
  const failed = workflows.filter((workflow) => workflow.status === 'failed')
  const blocked = workflows.filter((workflow) => workflow.status === 'blocked')
  const awaiting = workflows.filter((workflow) => workflow.status === 'awaiting_approval')
  const durations = completed
    .map((workflow) => workflow.durationMs)
    .filter((duration): duration is number => typeof duration === 'number')
  const actions = completed.reduce(
    (sum, workflow) => sum + workflow.steps.filter((step) => step.kind === 'action' && step.status === 'completed').length,
    0,
  )
  // Success rate measures executions that actually ran. Blocked runs were stopped by the
  // permission matrix before touching data and cancelled runs were abandoned by the user,
  // so neither is a failure and neither belongs in the denominator.
  const attempted = completed.length + failed.length

  const today = new Date()
  const activity = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (13 - index)))
    const key = dayLabel(date)
    const dayWorkflows = workflows.filter((workflow) => workflow.createdAt.slice(0, 10) === key)
    const dayAudit = audit.filter((entry) => entry.timestamp.slice(0, 10) === key && entry.result === 'success')
    return {
      label: date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      workflows: dayWorkflows.length,
      actions: dayAudit.length,
    }
  })

  const statuses: WorkflowStatus[] = ['completed', 'failed', 'blocked', 'awaiting_approval', 'cancelled', 'running']
  const outcomes = statuses
    .map((status) => ({
      label: status === 'awaiting_approval' ? 'Awaiting approval' : status[0].toUpperCase() + status.slice(1),
      value: workflows.filter((workflow) => workflow.status === status).length,
    }))
    .filter((row) => row.value > 0)

  const recentAudit = [...audit].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 6)

  return {
    stats: {
      workflows: workflows.length,
      completed: completed.length,
      failed: failed.length,
      blocked: blocked.length,
      awaitingApproval: awaiting.length,
      actions,
      attempted,
      successRate: attempted ? Math.round((completed.length / attempted) * 100) : 0,
      avgDurationMs: durations.length
        ? Math.round(durations.reduce((sum, duration) => sum + duration, 0) / durations.length)
        : 0,
    },
    activity,
    outcomes,
    recentWorkflows: workflows
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6)
      .map(toWorkflowSummary),
    recentAudit,
    dataMode: repo.driver,
    aiConfigured: ai.configured,
    aiProvider: ai.configured ? `${ai.provider} · ${ai.model}` : 'Deterministic parser',
  }
}

export function verificationLabel(status: VerificationStatus): string {
  return status === 'passed' ? 'Verified' : status === 'failed' ? 'Failed' : status === 'pending' ? 'Pending' : 'Not run'
}
