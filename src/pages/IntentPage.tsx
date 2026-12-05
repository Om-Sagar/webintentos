import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  CircleSlash,
  GitBranch,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react'

import type { ExecuteResponse, IntentInterpretation, PlanResponse, Workflow, WorkflowSummary } from '@shared/types'
import { GraphLegend, WorkflowGraph, graphStepsFromPlan, graphStepsFromWorkflow } from '../components/WorkflowGraph'
import { WorkflowSteps } from '../components/WorkflowSteps'
import { ResultView } from '../components/ResultView'
import { StatusPill } from '../components/StatusPill'
import { Badge, Button, Card, ErrorState, PageHeader, Spinner, cx } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { duration, timeAgo, titleCase } from '../lib/format'
import { useApi } from '../lib/useApi'
import { useToast } from '../lib/toast'

const EXAMPLES = [
  'Find all failed payments from November and generate a report.',
  'Compare the Dell XPS 14 and MacBook Air M3 on price, RAM and processor.',
  'Find why transaction TXN1024 failed.',
  'Generate a sales report for November.',
  'Show products below ₹50,000.',
  'Generate a report of the top-performing products.',
  'Delete all payment records.',
  'Compare these products.',
]

const SIMULATABLE = [
  'fetch_payments',
  'fetch_products',
  'filter_payments',
  'generate_sales_report',
  'generate_payment_report',
  'generate_product_report',
  'export_report',
  'compare_products',
]

export function IntentPage() {
  const [params, setParams] = useSearchParams()
  const initial = params.get('q') ?? ''
  const [text, setText] = useState(initial)
  const [plan, setPlan] = useState<PlanResponse | null>(null)
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [clarification, setClarification] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'plan' | 'execute' | 'approve' | 'retry' | 'cancel' | null>(null)
  const [simulate, setSimulate] = useState(false)
  const [simulateFailAt, setSimulateFailAt] = useState('fetch_payments')
  const [showTechnical, setShowTechnical] = useState(false)
  const toast = useToast()
  const recent = useApi<{ workflows: WorkflowSummary[] }>('/workflows')

  useEffect(() => {
    setText(initial)
  }, [initial])

  const canRun = Boolean(plan && !plan.requiresClarification)
  const failed = workflow?.status === 'failed' || workflow?.status === 'blocked'

  const submitPlan = async (value = text) => {
    if (value.trim().length < 3) {
      setError('Describe your goal in at least a few words.')
      return
    }
    setBusy('plan')
    setError(null)
    setClarification(null)
    setWorkflow(null)
    try {
      const result = await api.post<PlanResponse>('/intent/plan', { text: value })
      setPlan(result)
      if (value !== initial) setParams({ q: value }, { replace: true })
      if (result.requiresClarification && result.clarificationQuestion) {
        setClarification(result.clarificationQuestion)
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not interpret that intent.')
    } finally {
      setBusy(null)
    }
  }

  const execute = async () => {
    if (!plan) return
    setBusy('execute')
    setError(null)
    try {
      const result = await api.post<ExecuteResponse>('/intent/execute', {
        text,
        simulateFailAt: simulate ? simulateFailAt : null,
      })
      if (result.clarification) {
        setClarification(result.clarification)
        setBusy(null)
        return
      }
      setWorkflow(result.workflow)
      if (result.workflow) {
        const status = result.workflow.status
        toast.push(
          status === 'completed' ? 'success' : status === 'awaiting_approval' ? 'info' : 'error',
          status === 'completed'
            ? 'Workflow completed and verified.'
            : status === 'awaiting_approval'
              ? 'A destructive step is waiting for your confirmation.'
              : result.workflow.error?.message ?? 'The workflow did not complete.',
        )
      }
      recent.reload()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Execution failed before it started.')
    } finally {
      setBusy(null)
    }
  }

  const approve = async () => {
    if (!workflow) return
    setBusy('approve')
    setError(null)
    try {
      const result = await api.post<ExecuteResponse>(`/workflows/${workflow.id}/approve`)
      if (result.workflow) {
        setWorkflow(result.workflow)
        toast.push(result.workflow.status === 'completed' ? 'success' : 'error', result.workflow.error?.message ?? 'Destructive step approved and executed.')
      }
      recent.reload()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Approval failed.')
    } finally {
      setBusy(null)
    }
  }

  const retry = async () => {
    if (!workflow) return
    setBusy('retry')
    setError(null)
    try {
      const result = await api.post<{ workflow: Workflow }>(`/workflows/${workflow.id}/retry`)
      setWorkflow(result.workflow)
      toast.push(result.workflow.status === 'completed' ? 'success' : 'error', result.workflow.status === 'completed' ? 'Retry completed and verified.' : 'The retry did not complete.')
      recent.reload()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Retry failed.')
    } finally {
      setBusy(null)
    }
  }

  const cancel = async () => {
    if (!workflow) return
    setBusy('cancel')
    setError(null)
    try {
      const result = await api.post<{ workflow: Workflow }>(`/workflows/${workflow.id}/cancel`)
      setWorkflow(result.workflow)
      toast.push('info', 'Workflow cancelled.')
      recent.reload()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Cancellation failed.')
    } finally {
      setBusy(null)
    }
  }

  const graphSteps = useMemo(() => {
    if (workflow) return graphStepsFromWorkflow(workflow.steps)
    if (plan) return graphStepsFromPlan(plan.steps)
    return []
  }, [plan, workflow])

  const interpretation: IntentInterpretation | null = plan?.interpretation ?? workflow?.interpretation ?? null

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Core workspace"
        title="Intent Workspace"
        description="Describe the outcome. WebIntentOS interprets it, plans the shortest valid workflow, checks permissions, executes registered actions and verifies the state."
        actions={
          workflow ? (
            <Button
              variant="secondary"
              size="sm"
              icon={Sparkles}
              onClick={() => {
                setWorkflow(null)
                setPlan(null)
                setClarification(null)
                setError(null)
                setText('')
                setParams({}, { replace: true })
              }}
            >
              New intent
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="relative">
              <div className="pointer-events-none absolute -right-10 -top-16 size-52 rounded-full bg-accent/10 blur-[70px]" />
              <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                  <Terminal size={12} className="text-accent" />
                  intent / natural language
                </span>
                <span className="text-[10px] text-faint">⌘↵ to interpret</span>
              </div>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                    event.preventDefault()
                    void submitPlan()
                  }
                }}
                rows={4}
                placeholder="What would you like to accomplish? Describe your goal in natural language…"
                className="relative w-full resize-y bg-transparent px-4 py-3.5 text-[14px] leading-relaxed text-ink placeholder:text-faint focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSimulate((value) => !value)}
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10.5px] transition',
                      simulate
                        ? 'border-warn/40 bg-warn-soft text-warn'
                        : 'border-line bg-raised text-faint hover:text-muted',
                    )}
                    title="Deliberately fail the next data read to demonstrate recovery"
                  >
                    <AlertTriangle size={11} />
                    Simulate failure
                  </button>
                  {simulate ? (
                    <select
                      value={simulateFailAt}
                      onChange={(event) => setSimulateFailAt(event.target.value)}
                      className="h-6 rounded-md border border-line bg-raised px-1.5 font-mono text-[10px] text-body focus:outline-none"
                      aria-label="Which step should fail"
                    >
                      {SIMULATABLE.map((action) => (
                        <option key={action} value={action}>
                          at {action}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
                <Button size="sm" icon={Sparkles} loading={busy === 'plan'} onClick={() => void submitPlan()}>
                  Interpret & preview
                </Button>
              </div>
            </div>
          </Card>

          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setText(example)
                  setWorkflow(null)
                  setPlan(null)
                  setClarification(null)
                  setError(null)
                }}
                className="rounded-full border border-line bg-surface px-2.5 py-1 text-[10.5px] text-muted transition hover:border-accent/40 hover:text-ink"
              >
                {example}
              </button>
            ))}
          </div>

          {error ? <ErrorState message={error} /> : null}

          {clarification ? (
            <Card className="border-warn/30 p-4">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-warn/30 bg-warn-soft text-warn">
                  <Ban size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-ink">I need one detail before running this</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-body">{clarification}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {['Dell XPS 14 and MacBook Air M3', 'TXN1024', 'sales report', 'payment report', 'product performance report'].map(
                      (suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => {
                            setText(suggestion)
                            setClarification(null)
                          }}
                          className="rounded-full border border-line bg-raised px-2 py-0.5 text-[10.5px] text-muted hover:text-ink"
                        >
                          {suggestion}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              </div>
            </Card>
          ) : null}

          {plan && !workflow ? (
            <>
              <Card className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-8 items-center justify-center rounded-lg border border-accent-line bg-accent-soft text-accent">
                      <GitBranch size={15} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">
                        Planned workflow · {plan.steps.length} steps
                      </h2>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
                        Shortest dependency-aware sequence. Nothing has executed yet.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={plan.interpretation.source === 'llm' ? 'accent' : 'neutral'}>
                      {plan.interpretation.source === 'llm' ? 'LLM interpreter' : 'Deterministic parser'}
                    </Badge>
                    <Badge tone="neutral">{Math.round(plan.interpretation.confidence * 100)}% confidence</Badge>
                    {plan.blocked ? <Badge tone="bad">permission missing</Badge> : null}
                    {plan.destructive ? <Badge tone="warn">destructive</Badge> : null}
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-line bg-canvas-2 px-3 py-2">
                    <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">Intent</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink">{plan.interpretation.intent}</p>
                  </div>
                  <div className="rounded-lg border border-line bg-canvas-2 px-3 py-2">
                    <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">Entity · operation</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink">
                      {plan.interpretation.entity} · {plan.interpretation.operation}
                    </p>
                  </div>
                  <div className="rounded-lg border border-line bg-canvas-2 px-3 py-2">
                    <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">Required actions</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-ink">
                      {plan.interpretation.requiredActions.join(' → ') || 'none'}
                    </p>
                  </div>
                </div>

                <div className="mt-3">
                  <WorkflowGraph steps={graphSteps} height={320} />
                  <div className="mt-2">
                    <GraphLegend />
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-line bg-canvas-2 p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                      <ShieldCheck size={12} /> Permission validation
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {plan.permissions.map((permission) => (
                        <li key={permission.key} className="flex items-center gap-1.5 text-[11px]">
                          {permission.granted ? (
                            <Check size={12} className="text-ok" />
                          ) : (
                            <X size={12} className="text-bad" />
                          )}
                          <span className={permission.granted ? 'text-body' : 'text-bad'}>{permission.key}</span>
                        </li>
                      ))}
                      {!plan.permissions.length ? <li className="text-[11px] text-muted">No permissions required.</li> : null}
                    </ul>
                  </div>
                  <div className="rounded-lg border border-line bg-canvas-2 p-3">
                    <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Interpretation filters</p>
                    <pre className="scrollbar-none mt-1.5 max-h-[86px] overflow-auto font-mono text-[10px] leading-relaxed text-muted">
                      {JSON.stringify(plan.interpretation.filters, null, 2)}
                    </pre>
                  </div>
                </div>

                {plan.blocked ? (
                  <p className="mt-3 flex items-start gap-2 rounded-lg border border-bad/25 bg-bad-soft px-3 py-2 text-[11.5px] leading-relaxed text-bad">
                    <ShieldX size={13} className="mt-0.5 shrink-0" />
                    Your role is missing one or more permissions. Execution will be blocked and recorded, not silently skipped.
                  </p>
                ) : null}
                {plan.destructive && !plan.blocked ? (
                  <p className="mt-3 flex items-start gap-2 rounded-lg border border-warn/25 bg-warn-soft px-3 py-2 text-[11.5px] leading-relaxed text-warn">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    This plan includes a destructive step. Execution pauses for explicit approval before that step runs.
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <Button icon={Play} loading={busy === 'execute'} disabled={!canRun || plan.blocked} onClick={() => void execute()}>
                    Execute workflow
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setShowTechnical((value) => !value)}>
                    {showTechnical ? 'Hide' : 'Show'} interpretation JSON
                  </Button>
                  <span className="ml-auto text-[10.5px] text-faint">
                    {simulate ? `Simulated failure armed at ${simulateFailAt}` : 'Real records · real verification'}
                  </span>
                </div>
                {showTechnical ? (
                  <pre className="scrollbar-none mt-2 max-h-[240px] overflow-auto rounded-lg border border-line bg-canvas-2 p-3 font-mono text-[10.5px] leading-relaxed text-muted">
                    {JSON.stringify(plan.interpretation, null, 2)}
                  </pre>
                ) : null}
              </Card>
            </>
          ) : null}

          {workflow ? (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={workflow.status} />
                    <span className="font-mono text-[10px] text-faint">{workflow.id}</span>
                    <span className="text-[10px] text-faint">· {duration(workflow.durationMs)}</span>
                  </div>
                  <h2 className="mt-1.5 text-[14px] font-semibold tracking-[-0.01em] text-ink">{workflow.request}</h2>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    {workflow.interpretation.intent} · {workflow.steps.filter((step) => step.status === 'completed').length}/
                    {workflow.steps.length} steps completed · {timeAgo(workflow.createdAt)}
                  </p>
                </div>
                <Link
                  to={`/workflows/${workflow.id}`}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:text-ink"
                >
                  Execution detail <ChevronRight size={12} />
                </Link>
              </div>

              {workflow.status === 'awaiting_approval' ? (
                <div className="border-b border-warn/25 bg-warn-soft px-4 py-3">
                  <p className="flex items-center gap-2 text-[12px] font-medium text-warn">
                    <AlertTriangle size={14} />
                    Approval required before the destructive step
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-warn/90">
                    {workflow.error?.message ??
                      `“${workflow.steps.find((step) => step.status === 'awaiting_approval')?.label}” is paused. Nothing destructive has run.`}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="danger" icon={Check} loading={busy === 'approve'} onClick={() => void approve()}>
                      Approve & run
                    </Button>
                    <Button size="sm" variant="ghost" loading={busy === 'cancel'} onClick={() => void cancel()}>
                      Cancel workflow
                    </Button>
                  </div>
                </div>
              ) : null}

              {failed ? (
                <div className="border-b border-bad/25 bg-bad-soft px-4 py-3">
                  <p className="flex items-center gap-2 text-[12px] font-medium text-bad">
                    <CircleSlash size={14} />
                    {workflow.status === 'blocked' ? 'Execution blocked by permissions' : 'Execution failed'}
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-bad/90">{workflow.error?.message}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'retry'} onClick={() => void retry()}>
                      Retry failed step
                    </Button>
                    <Button size="sm" variant="ghost" loading={busy === 'cancel'} onClick={() => void cancel()}>
                      Cancel workflow
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="grid gap-4 p-4 lg:grid-cols-[1.15fr_1fr]">
                <div>
                  <WorkflowGraph steps={graphSteps} height={300} />
                  <div className="mt-2">
                    <GraphLegend />
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="rounded-xl border border-line bg-canvas-2 p-3.5">
                    <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                      {workflow.verification.status === 'passed' ? (
                        <ShieldCheck size={12} className="text-ok" />
                      ) : (
                        <ShieldX size={12} className="text-bad" />
                      )}
                      State verification
                    </p>
                    <p className="mt-1.5 text-[12px] font-medium text-ink">
                      {titleCase(workflow.verification.status)}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      Expected: {workflow.verification.expected}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      Actual: {workflow.verification.actual}
                    </p>
                  </div>

                  {workflow.result ? (
                    <div className="rounded-xl border border-line bg-canvas-2 p-3.5">
                      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Result</p>
                      <ResultView result={workflow.result} />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-line bg-canvas-2 p-3.5 text-[11.5px] leading-relaxed text-muted">
                      No result was produced. The workflow stopped before producing state.
                    </div>
                  )}
                </div>
              </div>

              <div className="border-t border-line px-4 py-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Step results</p>
                  <span className="text-[10px] text-faint">{workflow.steps.filter((step) => step.verification?.status === 'passed').length} verified</span>
                </div>
                <WorkflowSteps steps={workflow.steps} />
              </div>
            </Card>
          ) : null}

          {!plan && !workflow && !clarification ? (
            <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[11.5px] leading-relaxed text-muted">
              Nothing runs until you preview a plan. Interpretation and execution are separate API calls; the LLM never
              touches records or permissions.
            </div>
          ) : null}
        </div>

        <aside className="space-y-4">
          <Card className="overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <h2 className="text-[12.5px] font-semibold text-ink">Recent intents</h2>
              <p className="mt-0.5 text-[11px] text-muted">Your latest executions</p>
            </div>
            {recent.loading && !recent.data ? (
              <div className="px-4 py-4">
                <Spinner label="Loading history…" />
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {(recent.data?.workflows ?? []).slice(0, 6).map((item) => (
                  <li key={item.id}>
                    <Link to={`/workflows/${item.id}`} className="block px-4 py-2.5 transition hover:bg-raised">
                      <p className="truncate text-[11.5px] text-body">{item.request}</p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <StatusPill status={item.status} />
                        <span className="text-[9.5px] text-faint">{timeAgo(item.createdAt)}</span>
                      </div>
                    </Link>
                  </li>
                ))}
                {!recent.data?.workflows.length ? (
                  <li className="px-4 py-5 text-[11px] text-muted">No executions yet.</li>
                ) : null}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
              <ShieldCheck size={13} className="text-accent" />
              Execution guarantees
            </h2>
            <ul className="mt-2.5 space-y-2 text-[11px] leading-relaxed text-muted">
              <li className="flex gap-2">
                <Check size={12} className="mt-0.5 shrink-0 text-ok" />
                Only registered actions can run; generated SQL or shell is impossible.
              </li>
              <li className="flex gap-2">
                <Check size={12} className="mt-0.5 shrink-0 text-ok" />
                Permissions are checked in the backend against a stored matrix.
              </li>
              <li className="flex gap-2">
                <Check size={12} className="mt-0.5 shrink-0 text-ok" />
                Every action re-reads its result and records whether the state matched.
              </li>
              <li className="flex gap-2">
                <Check size={12} className="mt-0.5 shrink-0 text-ok" />
                Failures are explicit, retryable when safe, and always audited.
              </li>
            </ul>
          </Card>

          <Card className="p-4">
            <h2 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
              <Loader2 size={13} className="text-faint" />
              Failure testing
            </h2>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              Arm “Simulate failure” to make the next data read time out. The step fails, nothing is marked complete,
              and the Retry button runs it again for real.
            </p>
            <p className="mt-2 font-mono text-[10px] text-faint">never silent · always auditable</p>
          </Card>
        </aside>
      </div>

      {interpretation && workflow ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-[10.5px] text-faint">
          <span>
            Interpretation source: <span className="text-muted">{workflow.interpretation.source}</span>
          </span>
          <span className="hidden h-3 w-px bg-line sm:block" />
          <span>
            Required actions: <span className="font-mono text-muted">{workflow.interpretation.requiredActions.join(', ')}</span>
          </span>
          <span className="hidden h-3 w-px bg-line sm:block" />
          <span>
            Permissions checked: <span className="font-mono text-muted">{workflow.steps.find((step) => step.kind === 'permission')?.outputSummary ?? 'pending'}</span>
          </span>
        </div>
      ) : null}
    </div>
  )
}
