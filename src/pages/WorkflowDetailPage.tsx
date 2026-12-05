import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  CircleSlash,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  Sparkles,
} from 'lucide-react'

import type { ExecuteResponse, Workflow } from '@shared/types'
import { GraphLegend, WorkflowGraph, graphStepsFromWorkflow } from '../components/WorkflowGraph'
import { WorkflowSteps } from '../components/WorkflowSteps'
import { ResultView } from '../components/ResultView'
import { StatusPill } from '../components/StatusPill'
import {
  Badge,
  Button,
  Card,
  ErrorState,
  PageHeader,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { dateTimeLabel, duration, timeAgo, titleCase } from '../lib/format'
import { useApi } from '../lib/useApi'
import { useToast } from '../lib/toast'

export function WorkflowDetailPage() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const navigate = useNavigate()
  const { data, loading, error, reload, setData } = useApi<{ workflow: Workflow }>(id ? `/workflows/${id}` : null)
  const [busy, setBusy] = useState<'retry' | 'cancel' | 'approve' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const workflow = data?.workflow

  if (loading && !workflow) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-9 w-64 rounded-lg" />
        <div className="skeleton h-[420px] rounded-[18px]" />
      </div>
    )
  }

  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!workflow) return null

  const runAction = async (kind: 'retry' | 'cancel' | 'approve') => {
    setBusy(kind)
    setActionError(null)
    try {
      const result = await api.post<ExecuteResponse>(`/workflows/${workflow.id}/${kind}`)
      if (result.workflow) {
        setData({ workflow: result.workflow })
        toast.push(
          result.workflow.status === 'completed' ? 'success' : kind === 'cancel' ? 'info' : 'error',
          result.workflow.status === 'completed'
            ? 'Workflow recovered and verified.'
            : result.workflow.error?.message ?? 'The workflow did not complete.',
        )
      }
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : 'That action failed.')
    } finally {
      setBusy(null)
    }
  }

  const awaitingStep = workflow.steps.find((step) => step.status === 'awaiting_approval')
  const failed = workflow.status === 'failed' || workflow.status === 'blocked'

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-faint">
        <Link to="/workflows" className="inline-flex items-center gap-1 transition hover:text-ink">
          <ArrowLeft size={12} /> Workflow history
        </Link>
        <ChevronRight size={11} />
        <span className="font-mono text-[10px] text-muted">{workflow.id}</span>
      </div>

      <PageHeader
        eyebrow="Execution detail"
        title={workflow.request}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{workflow.interpretation.intent}</span>
            <span className="text-faint">·</span>
            <span>{timeAgo(workflow.createdAt)}</span>
            <span className="text-faint">·</span>
            <span className="font-mono text-[11px]">{duration(workflow.durationMs)}</span>
          </span>
        }
        actions={
          <>
            {workflow.status === 'awaiting_approval' ? (
              <Button variant="danger" icon={Check} loading={busy === 'approve'} onClick={() => void runAction('approve')}>
                Approve & run
              </Button>
            ) : null}
            {failed ? (
              <Button variant="secondary" icon={RefreshCw} loading={busy === 'retry'} onClick={() => void runAction('retry')}>
                Retry failed step
              </Button>
            ) : null}
            {workflow.status !== 'completed' && workflow.status !== 'cancelled' ? (
              <Button variant="ghost" loading={busy === 'cancel'} onClick={() => void runAction('cancel')}>
                Cancel
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => navigate('/intent')} icon={Sparkles}>
              New intent
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status={workflow.status} />
        <StatusPill status={workflow.verification.status} label={`Verification: ${titleCase(workflow.verification.status)}`} />
        <Badge tone={workflow.interpretation.source === 'llm' ? 'accent' : 'neutral'}>
          {workflow.interpretation.source === 'llm' ? 'LLM interpretation' : 'deterministic interpretation'}
        </Badge>
        {workflow.interpretation.destructive ? <Badge tone="warn">destructive plan</Badge> : null}
        <span className="text-[10.5px] text-faint">created {dateTimeLabel(workflow.createdAt)}</span>
      </div>

      {actionError ? <ErrorState message={actionError} /> : null}

      {workflow.status === 'awaiting_approval' ? (
        <Card className="border-warn/30 bg-warn-soft p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" />
            <div>
              <p className="text-[12.5px] font-medium text-warn">Waiting for explicit confirmation</p>
              <p className="mt-1 text-[12px] leading-relaxed text-warn/90">
                {awaitingStep?.label ?? 'A destructive step'} is paused. Nothing destructive has run yet. Approving
                executes it immediately.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {failed || workflow.error ? (
        <Card className="border-bad/25 bg-bad-soft p-4">
          <div className="flex items-start gap-2.5">
            <CircleSlash size={16} className="mt-0.5 shrink-0 text-bad" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-bad">
                {workflow.status === 'blocked' ? 'Blocked by permissions' : 'Execution failed'}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-bad/90">{workflow.error?.message}</p>
              {workflow.error ? (
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-bad/70">
                  {workflow.error.code} · {workflow.error.retryable ? 'retryable' : 'not retryable'}
                </p>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Execution graph</h2>
            <span className="text-[10.5px] text-faint">
              {workflow.steps.filter((step) => step.status === 'completed').length}/{workflow.steps.length} steps completed
            </span>
          </div>
          <WorkflowGraph steps={graphStepsFromWorkflow(workflow.steps)} height={360} />
          <div className="mt-2">
            <GraphLegend />
          </div>
        </Card>

        <Card className="space-y-4 p-4">
          <div>
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
              {workflow.verification.status === 'passed' ? (
                <ShieldCheck size={14} className="text-ok" />
              ) : (
                <ShieldX size={14} className="text-bad" />
              )}
              State verification
            </h2>
            <div className="mt-2 space-y-2 rounded-xl border border-line bg-canvas-2 p-3">
              <div>
                <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">Expected</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-body">{workflow.verification.expected}</p>
              </div>
              <div>
                <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">Actual</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-body">{workflow.verification.actual}</p>
              </div>
              {workflow.verification.detail ? (
                <p className="border-t border-line pt-2 text-[10.5px] leading-relaxed text-faint">
                  {workflow.verification.detail}
                </p>
              ) : null}
            </div>
          </div>

          <div>
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Result</h2>
            <div className="mt-2">
              {workflow.result ? (
                <ResultView result={workflow.result} />
              ) : (
                <p className="rounded-xl border border-line bg-canvas-2 p-3 text-[11.5px] leading-relaxed text-muted">
                  No result was produced. Nothing is reported as successful.
                </p>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Steps</h2>
          <span className="font-mono text-[10px] text-faint">
            {workflow.steps.filter((step) => step.verification?.status === 'passed').length} verified ·{' '}
            {workflow.steps.filter((step) => step.kind === 'action').length} registry actions
          </span>
        </div>
        <WorkflowSteps steps={workflow.steps} />
      </Card>

      <Card className="p-4">
        <details>
          <summary className="cursor-pointer list-none text-[12.5px] font-medium text-ink">
            Interpretation & required actions
          </summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Structured intent</p>
              <pre className="scrollbar-none mt-1 max-h-[260px] overflow-auto rounded-lg border border-line bg-canvas-2 p-3 font-mono text-[10.5px] leading-relaxed text-muted">
                {JSON.stringify(workflow.interpretation, null, 2)}
              </pre>
            </div>
            <div className="space-y-2">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Plan</p>
              <ul className="space-y-1">
                {workflow.steps.map((step) => (
                  <li key={step.id} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas-2 px-3 py-2 text-[11.5px]">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="font-mono text-[9.5px] text-faint">{step.kind}</span>
                      <span className="truncate text-body">{step.actionId ?? step.label}</span>
                    </span>
                    <StatusPill status={step.status} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      </Card>
    </div>
  )
}

