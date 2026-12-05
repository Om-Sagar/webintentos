import type {
  ExecuteResponse,
  IntentInterpretation,
  SessionUser,
  StepStatus,
  Verification,
  Workflow,
  WorkflowResult,
  WorkflowStep,
} from '../../shared/types'
import { ApiError, conflict, forbidden } from '../errors'
import type { Repo } from '../repo/types'
import { has, rolePermissions } from '../services/permissions'
import { recordAudit } from '../services/audit'
import { getAction, paramsForAction } from './actions'
import type { ActionResult } from './actions'
import { interpret } from './intent'
import { buildPlan, planPermissions } from './planner'
import { withOneRetry } from './retry'

export interface ExecuteInput {
  text: string
  user: SessionUser
  repo: Repo
  confirmDestructive?: boolean
  simulateFailAt?: string | null
  workflowId?: string | null
}

interface RunOptions {
  confirmDestructive: boolean
  simulateFailAt: string | null
}

const now = () => new Date().toISOString()

function emptyResult(): WorkflowResult {
  return {
    summary: '',
    table: null,
    comparison: null,
    products: null,
    payments: null,
    report: null,
    export: null,
    deleted: null,
    analysis: null,
  }
}

function mergeResult(current: WorkflowResult | null, next: ActionResult): WorkflowResult {
  const merged = current ?? emptyResult()
  merged.summary = next.summary
  if (next.table) merged.table = next.table
  if (next.comparison) merged.comparison = next.comparison
  if (next.products) merged.products = next.products
  if (next.payments) merged.payments = next.payments
  if (next.report) merged.report = next.report
  if (next.export) merged.export = next.export
  if (next.deleted !== null) merged.deleted = next.deleted
  if (next.analysis) merged.analysis = next.analysis
  return merged
}

function toVerification(result: ActionResult['verification']): Verification {
  return {
    status: result.passed ? 'passed' : 'failed',
    expected: result.expected,
    actual: result.actual,
    detail: result.detail,
    checkedAt: now(),
  }
}

export async function save(workflow: Workflow, repo: Repo): Promise<Workflow> {
  const updated = await repo.workflows.update(workflow.id, {
    status: workflow.status,
    steps: workflow.steps,
    error: workflow.error,
    verification: workflow.verification,
    result: workflow.result,
    awaitingStepId: workflow.awaitingStepId,
    startedAt: workflow.startedAt,
    finishedAt: workflow.finishedAt,
    durationMs: workflow.durationMs,
  })
  return updated ?? workflow
}

function skipDependents(workflow: Workflow): void {
  let changed = true
  while (changed) {
    changed = false
    for (const step of workflow.steps) {
      if (step.status !== 'pending') continue
      const blocked = step.dependsOn.some((dependencyId) => {
        const dependency = workflow.steps.find((candidate) => candidate.id === dependencyId)
        return dependency?.status === 'failed' || dependency?.status === 'skipped'
      })
      if (blocked) {
        step.status = 'skipped'
        changed = true
      }
    }
  }
}

function finish(workflow: Workflow, status: Workflow['status']): void {
  workflow.status = status
  workflow.finishedAt = now()
  workflow.durationMs = workflow.startedAt
    ? Math.max(0, Date.parse(workflow.finishedAt) - Date.parse(workflow.startedAt))
    : null
}

async function runStep(
  step: WorkflowStep,
  workflow: Workflow,
  repo: Repo,
  results: Record<string, ActionResult>,
  options: RunOptions,
): Promise<void> {
  step.status = 'running'
  step.startedAt = now()
  const start = Date.now()

  if (step.kind === 'permission') {
    const required = planPermissions(
      workflow.steps
        .filter((candidate) => candidate.kind === 'action' && candidate.permission)
        .map((candidate) => ({
          id: candidate.id,
          label: candidate.label,
          description: candidate.description,
          kind: 'action' as const,
          actionId: candidate.actionId,
          dependsOn: candidate.dependsOn,
          permission: candidate.permission,
          destructive: candidate.destructive,
        })),
    )
    const granted = await rolePermissions(repo, workflow.createdBy.role)
    const missing = required.filter((permission) => !has(granted, permission))
    step.outputSummary = `${required.length - missing.length} of ${required.length} permissions granted`
    step.finishedAt = now()
    step.durationMs = Date.now() - start

    if (missing.length) {
      step.status = 'failed'
      const message = `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not granted to the ${workflow.createdBy.role} role.`
      step.error = { code: 'PERMISSION_DENIED', message, retryable: false }
      step.verification = {
        status: 'failed',
        expected: `Permissions granted: ${required.join(', ')}`,
        actual: `Missing: ${missing.join(', ')}`,
        detail: 'The server permission matrix denied this workflow before any data was read.',
        checkedAt: now(),
      }
      workflow.error = { code: 'PERMISSION_DENIED', message, retryable: false }
      workflow.verification = step.verification
      for (const permission of missing) {
        const owner = workflow.steps.find((candidate) => candidate.permission === permission)
        await recordAudit(repo, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: owner?.actionId ?? null,
          actionLabel: owner?.label ?? 'Validate permissions',
          workflowId: workflow.id,
          permission: { key: permission, granted: false },
          result: 'denied',
          message,
          verification: 'failed',
          error: 'PERMISSION_DENIED',
        })
      }
      skipDependents(workflow)
      finish(workflow, 'blocked')
      await save(workflow, repo)
      return
    }

    step.status = 'completed'
    step.result = { granted: required }
    step.verification = {
      status: 'passed',
      expected: `Permissions granted: ${required.join(', ')}`,
      actual: `All ${required.length} granted to ${workflow.createdBy.role}`,
      detail: 'Checked against the stored role permission matrix.',
      checkedAt: now(),
    }
    await recordAudit(repo, {
      user: workflow.createdBy,
      intent: workflow.request,
      actionId: 'permission',
      actionLabel: 'Validate permissions',
      workflowId: workflow.id,
      result: 'success',
      message: step.verification.actual,
      verification: 'passed',
    })
    return
  }

  if (step.kind === 'action') {
    const action = step.actionId ? getAction(step.actionId) : undefined
    if (!action) {
      step.status = 'failed'
      step.error = { code: 'UNSUPPORTED_ACTION', message: 'The action is not in the registry.', retryable: false }
      workflow.error = step.error
      skipDependents(workflow)
      finish(workflow, 'failed')
      await save(workflow, repo)
      return
    }

    if (options.simulateFailAt === action.id) {
      step.status = 'failed'
      step.error = {
        code: 'UPSTREAM_TIMEOUT',
        message: 'The upstream data service did not respond within 8 seconds. This failure was simulated for testing.',
        retryable: true,
      }
      step.verification = {
        status: 'failed',
        expected: `${action.label} completes`,
        actual: 'Upstream read timed out',
        detail: 'No state was changed. Retrying is safe.',
        checkedAt: now(),
      }
      workflow.error = step.error
      workflow.verification = step.verification
      await recordAudit(repo, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params: paramsForAction(action.id, workflow.interpretation.filters),
        permission: { key: action.permission, granted: true },
        result: 'failure',
        message: step.error.message,
        verification: 'failed',
        error: step.error.message,
      })
      skipDependents(workflow)
      finish(workflow, 'failed')
      await save(workflow, repo)
      return
    }

    if (action.destructive && !options.confirmDestructive) {
      step.status = 'awaiting_approval'
      step.outputSummary = 'Waiting for explicit confirmation before a destructive change.'
      step.finishedAt = now()
      step.durationMs = Date.now() - start
      workflow.status = 'awaiting_approval'
      workflow.awaitingStepId = step.id
      await recordAudit(repo, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params: paramsForAction(action.id, workflow.interpretation.filters),
        permission: { key: action.permission, granted: true },
        result: 'pending_approval',
        message: `“${action.label}” needs explicit confirmation before it can run.`,
        verification: 'not_run',
      })
      await save(workflow, repo)
      return
    }

    if (action.destructive && options.confirmDestructive) {
      const granted = await rolePermissions(repo, workflow.createdBy.role)
      if (!has(granted, action.permission)) {
        step.status = 'failed'
        step.error = {
          code: 'PERMISSION_DENIED',
          message: `Confirmation cannot override permissions: ${action.permission} is not granted.`,
          retryable: false,
        }
        workflow.error = step.error
        await recordAudit(repo, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: action.id,
          actionLabel: action.label,
          workflowId: workflow.id,
          permission: { key: action.permission, granted: false },
          result: 'denied',
          message: step.error.message,
          verification: 'failed',
          error: 'PERMISSION_DENIED',
        })
        skipDependents(workflow)
        finish(workflow, 'blocked')
        await save(workflow, repo)
        return
      }
    }

    const params = paramsForAction(action.id, workflow.interpretation.filters)
    step.inputSummary = Object.entries(params)
      .filter(([, value]) => value !== '' && value !== null && value !== undefined && value !== false)
      .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`)
      .join(' · ')

    let attemptsUsed = 1
    let recoveryNote = ''

    try {
      const outcome = await withOneRetry(() =>
        action.execute({
          user: workflow.createdBy,
          repo,
          params,
          deps: results,
          workflowId: workflow.id,
          intent: workflow.request,
        }),
      )
      attemptsUsed = outcome.attempts
      step.attempts = outcome.attempts
      if (outcome.recovered && outcome.firstError) {
        recoveryNote = ` · recovered on automatic retry (${outcome.firstError.code})`
      }
      if (!outcome.ok) throw outcome.error
      const result = outcome.value
      step.finishedAt = now()
      step.durationMs = Date.now() - start
      step.outputSummary = `${result.summary}${recoveryNote}`
      step.verification = toVerification(result.verification)
      step.result = result

      if (!result.verification.passed) {
        step.status = 'failed'
        step.error = {
          code: 'VERIFICATION_FAILED',
          message: `The action ran, but its result did not match the expected state. ${result.verification.detail}`,
          retryable: true,
        }
        workflow.error = step.error
        workflow.verification = step.verification
        await recordAudit(repo, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: action.id,
          actionLabel: action.label,
          workflowId: workflow.id,
          params,
          permission: { key: action.permission, granted: true },
          result: 'failure',
          message: step.error.message,
          verification: 'failed',
          error: 'VERIFICATION_FAILED',
        })
        skipDependents(workflow)
        finish(workflow, 'failed')
        await save(workflow, repo)
        return
      }

      results[step.id] = result
      workflow.result = mergeResult(workflow.result, result)
      workflow.verification = step.verification
      step.status = 'completed'
      await recordAudit(repo, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params,
        permission: { key: action.permission, granted: true },
        result: 'success',
        message: `${result.summary}${recoveryNote}`,
        verification: 'passed',
      })
    } catch (error) {
      step.finishedAt = now()
      step.durationMs = Date.now() - start
      const apiError =
        error instanceof ApiError
          ? error
          : new ApiError(500, 'ACTION_FAILED', (error as Error).message || 'The action failed unexpectedly.', {
              retryable: false,
            })
      const attemptNote = attemptsUsed > 1 ? ' Retried automatically once; both attempts failed.' : ''
      const failureMessage = `${apiError.message}${attemptNote}`
      step.status = 'failed'
      step.attempts = attemptsUsed
      step.error = { code: apiError.code, message: failureMessage, retryable: apiError.retryable }
      step.verification = {
        status: 'failed',
        expected: `${action.label} completes`,
        actual: failureMessage,
        detail: apiError.retryable ? 'The failure is retryable.' : 'The failure needs a change before retrying.',
        checkedAt: now(),
      }
      workflow.error = step.error
      workflow.verification = step.verification
      await recordAudit(repo, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params,
        permission: { key: action.permission, granted: apiError.status !== 403 },
        result: apiError.status === 403 ? 'denied' : 'failure',
        message: failureMessage,
        verification: 'failed',
        error: apiError.code,
      })
      skipDependents(workflow)
      finish(workflow, apiError.status === 403 ? 'blocked' : 'failed')
      await save(workflow, repo)
      return
    }
    return
  }

  if (step.kind === 'verify') {
    const actionSteps = workflow.steps.filter((candidate) => candidate.kind === 'action')
    const completed = actionSteps.filter((candidate) => candidate.status === 'completed')
    const verified = completed.every((candidate) => candidate.verification?.status === 'passed')
    const passed = completed.length === actionSteps.length && verified && Boolean(workflow.result)
    step.finishedAt = now()
    step.durationMs = Date.now() - start
    step.status = passed ? 'completed' : 'failed'
    step.verification = {
      status: passed ? 'passed' : 'failed',
      expected: 'All action steps completed with passed verification and a persisted result',
      actual: `${completed.length} of ${actionSteps.length} actions completed, result ${workflow.result ? 'present' : 'missing'}`,
      detail: 'Independent check of every action’s verification before closing the workflow.',
      checkedAt: now(),
    }
    step.outputSummary = passed
      ? 'All action results and verification checks passed'
      : 'Final state did not match the expected state'
    workflow.verification = step.verification
    if (!passed) {
      step.error = {
        code: 'VERIFICATION_FAILED',
        message: 'The workflow finished its actions but the final state did not verify.',
        retryable: true,
      }
      workflow.error = step.error
      skipDependents(workflow)
      finish(workflow, 'failed')
      await save(workflow, repo)
    }
    return
  }

  // Audit step: append the closing entry and never fabricate a success.
  const allActionSteps = workflow.steps.filter((candidate) => candidate.kind === 'action')
  const completed = allActionSteps.filter((candidate) => candidate.status === 'completed')
  const passed = completed.length === allActionSteps.length
  step.finishedAt = now()
  step.durationMs = Date.now() - start
  step.status = passed ? 'completed' : 'skipped'
  step.outputSummary = passed ? 'Execution summary appended to the audit trail' : 'Nothing to append'
  step.verification = {
    status: passed ? 'passed' : 'not_run',
    expected: 'An audit entry exists for this execution',
    actual: passed ? 'Entry written and read back' : 'Skipped because the workflow did not complete',
    detail: 'Audit entries are append-only.',
    checkedAt: now(),
  }
  if (passed) {
    await recordAudit(repo, {
      user: workflow.createdBy,
      intent: workflow.request,
      actionId: 'audit',
      actionLabel: 'Save execution history',
      workflowId: workflow.id,
      result: 'success',
      message: workflow.result?.summary || 'Workflow completed.',
      verification: 'passed',
    })
  }
}

async function run(workflow: Workflow, repo: Repo, options: RunOptions): Promise<Workflow> {
  workflow.status = 'running'
  workflow.startedAt = workflow.startedAt ?? now()
  workflow.finishedAt = null
  workflow.durationMs = null
  workflow.error = null
  workflow.awaitingStepId = null
  workflow.verification = {
    status: 'pending',
    expected: 'All planned steps complete and verify',
    actual: 'Execution in progress',
    detail: '',
    checkedAt: null,
  }

  const results: Record<string, ActionResult> = {}
  for (const step of workflow.steps) {
    if (step.kind === 'action' && step.status === 'completed' && step.result) {
      results[step.id] = step.result as ActionResult
    }
  }

  while (workflow.status === 'running') {
    const pending = workflow.steps.filter((step) => step.status === 'pending')
    if (!pending.length) break
    const ready = pending.filter((step) =>
      step.dependsOn.every((dependencyId) => {
        const dependency = workflow.steps.find((candidate) => candidate.id === dependencyId)
        return dependency?.status === 'completed'
      }),
    )
    if (!ready.length) {
      workflow.status = 'failed'
      workflow.error = {
        code: 'DEPENDENCY_UNRESOLVED',
        message: 'The workflow could not be scheduled because a dependency never completed.',
        retryable: false,
      }
      break
    }
    await Promise.all(ready.map((step) => runStep(step, workflow, repo, results, options)))
    if (workflow.status !== 'running') break
    await save(workflow, repo)
  }

  const currentStatus = workflow.status as Workflow['status']
  if (currentStatus === 'running' || currentStatus === 'awaiting_approval') {
    if (currentStatus === 'running') {
      const allDone = workflow.steps.every((step) => step.status === 'completed')
      if (allDone) {
        workflow.verification = {
          status: 'passed',
          expected: 'Every planned step completed and verified',
          actual: `${workflow.steps.length} of ${workflow.steps.length} steps completed`,
          detail: workflow.result?.summary || 'Workflow completed.',
          checkedAt: now(),
        }
        finish(workflow, 'completed')
      } else {
        finish(workflow, 'failed')
      }
    }
  }

  const finalStatus = workflow.status as Workflow['status']
  if (finalStatus === 'completed' && workflow.verification.status !== 'passed') {
    workflow.verification = {
      status: 'failed',
      expected: 'Verified final state',
      actual: workflow.verification.actual,
      detail: 'The workflow could not verify its final state.',
      checkedAt: now(),
    }
    workflow.status = 'failed'
    workflow.error = {
      code: 'VERIFICATION_FAILED',
      message: 'Execution finished without a passing verification.',
      retryable: true,
    }
  }

  await save(workflow, repo)
  return workflow
}

function stepFromPlan(step: ReturnType<typeof buildPlan>[number]): WorkflowStep {
  return {
    id: step.id,
    label: step.label,
    description: step.description,
    kind: step.kind,
    actionId: step.actionId,
    dependsOn: step.dependsOn,
    status: 'pending' as StepStatus,
    permission: step.permission,
    destructive: step.destructive,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    inputSummary: null,
    outputSummary: null,
    error: null,
    verification: null,
    result: null,
  }
}

export async function executeIntent(input: ExecuteInput): Promise<ExecuteResponse> {
  const { text, user, repo } = input

  if (input.workflowId) {
    const workflow = await repo.workflows.findById(input.workflowId)
    if (!workflow) throw new ApiError(404, 'NOT_FOUND', 'That workflow does not exist.')
    if (workflow.createdBy.id !== user.id && user.role !== 'admin') {
      throw forbidden('Only the person who started this workflow (or an admin) can approve it.')
    }
    if (workflow.status !== 'awaiting_approval' || !workflow.awaitingStepId) {
      throw conflict('This workflow is not waiting for approval.')
    }
    const step = workflow.steps.find((candidate) => candidate.id === workflow.awaitingStepId)
    if (!step) throw conflict('The approval step is missing from the workflow.')
    step.status = 'pending'
    step.error = null
    step.outputSummary = null
    workflow.awaitingStepId = null
    workflow.error = null
    await save(workflow, repo)
    await recordAudit(repo, {
      user,
      intent: workflow.request,
      actionId: step.actionId,
      actionLabel: 'Approve destructive action',
      workflowId: workflow.id,
      permission: step.permission ? { key: step.permission, granted: true } : null,
      result: 'success',
      message: `${user.name} confirmed “${step.label}”.`,
      verification: 'not_run',
    })
    const completed = await run(workflow, repo, { confirmDestructive: true, simulateFailAt: null })
    return { workflow: completed, clarification: null }
  }

  const interpretation: IntentInterpretation = await interpret(text, repo)
  if (interpretation.requiresClarification) {
    return { workflow: null, clarification: interpretation.clarificationQuestion }
  }

  const plan = buildPlan(interpretation)
  const workflow: Workflow = {
    id: `wf_${crypto.randomUUID().replaceAll('-', '').slice(0, 14)}`,
    request: text,
    interpretation,
    steps: plan.map(stepFromPlan),
    status: 'running',
    createdBy: user,
    createdAt: now(),
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    verification: {
      status: 'pending',
      expected: 'All planned steps complete and verify',
      actual: 'Execution in progress',
      detail: '',
      checkedAt: null,
    },
    result: null,
    awaitingStepId: null,
    error: null,
  }

  await repo.workflows.create(workflow)
  await recordAudit(repo, {
    user,
    intent: text,
    actionId: 'workflow',
    actionLabel: 'Intent accepted',
    workflowId: workflow.id,
    result: 'success',
    message: `Planned ${plan.length} steps with ${interpretation.source === 'llm' ? 'the LLM interpreter' : 'the deterministic parser'}.`,
    verification: 'not_run',
  })

  const executed = await run(workflow, repo, {
    confirmDestructive: Boolean(input.confirmDestructive),
    simulateFailAt: input.simulateFailAt ?? null,
  })
  return { workflow: executed, clarification: null }
}

export async function retryWorkflow(workflow: Workflow, repo: Repo, user: SessionUser): Promise<Workflow> {
  if (workflow.status === 'running') throw conflict('This workflow is still running.')
  if (workflow.status === 'awaiting_approval') throw conflict('Approve or cancel this workflow first.')
  if (workflow.status === 'completed') throw conflict('Completed workflows do not need a retry.')
  if (workflow.status === 'cancelled') throw conflict('Cancelled workflows cannot be retried.')

  for (const step of workflow.steps) {
    if (step.status === 'failed' || step.status === 'skipped' || step.status === 'awaiting_approval') {
      step.status = 'pending'
      step.error = null
      step.startedAt = null
      step.finishedAt = null
      step.durationMs = null
      step.verification = null
      step.outputSummary = null
      step.result = null
    }
  }

  workflow.status = 'running'
  workflow.finishedAt = null
  workflow.durationMs = null
  workflow.awaitingStepId = null
  workflow.verification = {
    status: 'pending',
    expected: 'All planned steps complete and verify',
    actual: 'Retrying after a failure',
    detail: '',
    checkedAt: null,
  }
  await save(workflow, repo)

  await recordAudit(repo, {
    user,
    intent: workflow.request,
    actionId: 'retry',
    actionLabel: 'Retry workflow',
    workflowId: workflow.id,
    result: 'success',
    message: `Retrying ${workflow.steps.filter((step) => step.status === 'pending').length} pending steps.`,
    verification: 'not_run',
  })

  return run(workflow, repo, { confirmDestructive: false, simulateFailAt: null })
}

export async function cancelWorkflow(workflow: Workflow, repo: Repo, user: SessionUser): Promise<Workflow> {
  if (workflow.status === 'completed' || workflow.status === 'cancelled') {
    throw conflict('This workflow is already finished.')
  }
  for (const step of workflow.steps) {
    if (step.status === 'pending' || step.status === 'awaiting_approval') step.status = 'skipped'
  }
  finish(workflow, 'cancelled')
  workflow.awaitingStepId = null
  workflow.verification = {
    status: 'not_run',
    expected: 'A completed workflow',
    actual: 'Cancelled before completion',
    detail: 'No further steps were executed.',
    checkedAt: now(),
  }
  await save(workflow, repo)
  await recordAudit(repo, {
    user,
    intent: workflow.request,
    actionId: 'cancel',
    actionLabel: 'Cancel workflow',
    workflowId: workflow.id,
    result: 'cancelled',
    message: 'The workflow was cancelled before it completed.',
    verification: 'not_run',
  })
  return workflow
}
