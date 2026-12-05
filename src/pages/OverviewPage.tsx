import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Compass,
  Database,
  GitBranch,
  ShieldAlert,
  Sparkles,
  Timer,
  XCircle,
  Zap,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { Overview } from '@shared/types'
import { StatusPill } from '../components/StatusPill'
import { Button, Card, EmptyState, ErrorState, StatCard, TableWrap, Td, Th } from '../components/ui'
import { duration, timeAgo } from '../lib/format'
import { useApi } from '../lib/useApi'

const EXAMPLES = [
  'Find all failed payments from November and generate a report',
  'Compare the Dell XPS 14 and MacBook Air M3',
  'Find why TXN1024 failed',
  'Show products below ₹50,000',
]

const OUTCOME_COLORS = ['var(--color-ok)', 'var(--color-bad)', 'var(--color-warn)', 'var(--color-info)', 'var(--color-faint)']

export function OverviewPage() {
  const navigate = useNavigate()
  const { data, loading, error, reload } = useApi<Overview>('/overview')
  const [text, setText] = useState('')

  const start = (value: string) => {
    navigate(`/intent?q=${encodeURIComponent(value.trim())}`)
  }

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="skeleton h-9 w-56 rounded-lg" />
        <div className="skeleton h-[104px] rounded-[18px]" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="skeleton h-[112px] rounded-[18px]" />
          ))}
        </div>
      </div>
    )
  }

  if (error && !data) return <ErrorState message={error} onRetry={reload} />
  if (!data) return null

  const { stats, activity, outcomes, recentWorkflows, recentAudit } = data

  return (
    <div className="animate-fade-up space-y-5">
      <section className="aurora card relative overflow-hidden px-5 py-7 sm:px-7 sm:py-9">
        <div className="grid-bg pointer-events-none absolute inset-0 opacity-40" />
        <div className="animate-drift pointer-events-none absolute -right-24 -top-40 size-[380px] rounded-full bg-accent/10 blur-[100px]" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 size-[260px] rounded-full bg-info/10 blur-[90px]" />

        <div className="relative grid gap-7 lg:grid-cols-[1.55fr_0.85fr] lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-accent-line bg-accent-soft px-3 py-1 text-[10.5px] font-medium uppercase tracking-[0.12em] text-accent">
                <span className="pulse-dot size-1.5 rounded-full bg-accent" />
                Intent runtime · live
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">control room</span>
            </div>

            <h1 className="mt-4 max-w-3xl font-display text-[38px] leading-[1.02] text-ink sm:text-[48px]">
              What do you want to <span className="italic text-accent">accomplish</span>?
            </h1>
            <p className="mt-3 max-w-xl text-[13.5px] leading-relaxed text-muted">
              One sentence becomes a permission-checked workflow that reads real records, executes registered actions
              and verifies the result — then writes it all to the audit trail.
            </p>

            <form
              onSubmit={(event) => {
                event.preventDefault()
                if (text.trim().length >= 3) start(text)
              }}
              className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div className="relative min-w-0 flex-1">
                <Sparkles size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-accent" />
                <input
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Describe your goal — e.g. find failed payments"
                  className="h-[52px] w-full rounded-[14px] border border-line bg-canvas/60 pl-11 pr-3 text-[13.5px] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] placeholder:text-faint backdrop-blur transition focus:border-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/15"
                  aria-label="Describe your intent"
                />
                <span className="absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[9px] text-faint sm:block">
                  ⌘↵
                </span>
              </div>
              <Button type="submit" size="lg" className="h-[52px] shrink-0 px-5" icon={ArrowRight}>
                Open workspace
              </Button>
            </form>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => setText(example)}
                  className="rounded-full border border-line bg-raised/70 px-2.5 py-1 text-[10.5px] text-muted transition hover:border-accent/40 hover:text-ink"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          <div className="hidden lg:block">
            <div className="rounded-[18px] border border-line bg-canvas/50 p-4 backdrop-blur-sm">
              <p className="flex items-center gap-1.5 eyebrow">
                <Compass size={12} className="text-accent" /> the pipeline
              </p>
              <ol className="mt-3 space-y-2">
                {[
                  ['Interpret', 'Rooted in a fixed action registry'],
                  ['Plan', 'Shortest dependency-aware workflow'],
                  ['Check', 'Permissions verified by the backend'],
                  ['Execute', 'Real records, no simulations'],
                  ['Verify', 'State re-read before “completed”'],
                ].map(([label, detail], index) => (
                  <li key={label} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-accent-line bg-accent-soft font-mono text-[9px] text-accent">
                      {index + 1}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-medium text-ink">{label}</span>
                      <span className="block text-[10.5px] leading-relaxed text-faint">{detail}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-3 border-t border-line pt-2.5 font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
                nothing runs before you preview
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Executed workflows"
          value={stats.workflows}
          detail={`${stats.completed} completed · ${stats.failed} failed · ${stats.blocked} blocked`}
          icon={GitBranch}
          tone="accent"
        />
        <StatCard
          label="Success rate"
          value={`${stats.successRate}%`}
          detail={`${stats.completed} completed of ${stats.attempted} attempted · blocked and cancelled runs excluded`}
          icon={CheckCircle2}
          tone="ok"
        />
        <StatCard
          label="Failed executions"
          value={stats.failed}
          detail="Open a workflow to inspect the failing step and retry"
          icon={XCircle}
          tone="bad"
        />
        <StatCard
          label="Pending approvals"
          value={stats.awaitingApproval}
          detail="Destructive steps paused for explicit confirmation"
          icon={ShieldAlert}
          tone="warn"
        />
        <StatCard
          label="Actions performed"
          value={stats.actions}
          detail="Registered actions completed inside workflows"
          icon={Zap}
          tone="accent"
        />
        <StatCard
          label="Average duration"
          value={duration(stats.avgDurationMs)}
          detail="Wall-clock time per completed workflow"
          icon={Timer}
          tone="neutral"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Execution activity</h2>
              <p className="mt-0.5 text-[11.5px] text-muted">Workflows and successful actions over the last 14 days</p>
            </div>
            <div className="flex items-center gap-3 text-[10.5px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-accent" /> Workflows
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-info" /> Actions
              </span>
            </div>
          </div>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activity} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <defs>
                  <linearGradient id="workflowsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="actionsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-info)" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="var(--color-info)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--color-line)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--color-faint)', fontSize: 10 }}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--color-line)' }}
                  minTickGap={20}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'var(--color-faint)', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--color-surface)',
                    border: '1px solid var(--color-line)',
                    borderRadius: 10,
                    fontSize: 11,
                    color: 'var(--color-ink)',
                  }}
                  labelStyle={{ color: 'var(--color-muted)', fontSize: 10 }}
                />
                <Area
                  type="monotone"
                  dataKey="actions"
                  stroke="var(--color-info)"
                  strokeWidth={1.6}
                  fill="url(#actionsArea)"
                  name="Actions"
                />
                <Area
                  type="monotone"
                  dataKey="workflows"
                  stroke="var(--color-accent)"
                  strokeWidth={1.8}
                  fill="url(#workflowsArea)"
                  name="Workflows"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Outcomes</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">Workflow status across all visible executions</p>
          </div>
          {outcomes.length ? (
            <div className="flex items-center gap-4">
              <div className="h-[160px] w-[150px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={outcomes}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={38}
                      outerRadius={62}
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {outcomes.map((entry, index) => (
                        <Cell key={entry.label} fill={OUTCOME_COLORS[index % OUTCOME_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: 'var(--color-surface)',
                        border: '1px solid var(--color-line)',
                        borderRadius: 10,
                        fontSize: 11,
                        color: 'var(--color-ink)',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="min-w-0 flex-1 space-y-1.5">
                {outcomes.map((entry, index) => (
                  <li key={entry.label} className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="flex min-w-0 items-center gap-1.5 text-muted">
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ background: OUTCOME_COLORS[index % OUTCOME_COLORS.length] }}
                      />
                      <span className="truncate">{entry.label}</span>
                    </span>
                    <span className="font-mono text-[11px] text-ink">{entry.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="py-10 text-center text-[12px] text-muted">No executions yet. Start with an intent.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Recent workflows</h2>
            <Link to="/workflows" className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-ink">
              History <ArrowUpRight size={12} />
            </Link>
          </div>
          {recentWorkflows.length ? (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Request</Th>
                  <Th>Status</Th>
                  <Th>Duration</Th>
                  <Th>When</Th>
                </tr>
              </thead>
              <tbody>
                {recentWorkflows.map((workflow) => (
                  <tr key={workflow.id} className="group transition hover:bg-raised/60">
                    <Td className="max-w-[280px]">
                      <Link to={`/workflows/${workflow.id}`} className="block">
                        <span className="block truncate font-medium text-ink">{workflow.request}</span>
                        <span className="mt-0.5 block truncate font-mono text-[10px] text-faint">{workflow.intent}</span>
                      </Link>
                    </Td>
                    <Td>
                      <StatusPill status={workflow.status} />
                    </Td>
                    <Td className="font-mono text-[11px] text-muted">{duration(workflow.durationMs)}</Td>
                    <Td className="text-muted">{timeAgo(workflow.createdAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <EmptyState
              icon={GitBranch}
              title="No executions yet"
              description="Describe a goal in the Intent Workspace and WebIntentOS will plan, run and verify it."
              action={<Button size="sm" onClick={() => navigate('/intent')}>Open workspace</Button>}
            />
          )}
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
              <Activity size={14} className="text-accent" />
              Recent audit events
            </h2>
            <Link to="/audit" className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-ink">
              Logs <ArrowUpRight size={12} />
            </Link>
          </div>
          <ul className="divide-y divide-line">
            {recentAudit.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2.5 px-4 py-2.5">
                <span
                  className={`mt-1 size-1.5 shrink-0 rounded-full ${
                    entry.result === 'success'
                      ? 'bg-ok'
                      : entry.result === 'denied'
                        ? 'bg-warn'
                        : entry.result === 'failure'
                          ? 'bg-bad'
                          : 'bg-info'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] text-body">{entry.message}</p>
                  <p className="mt-0.5 truncate font-mono text-[9.5px] text-faint">
                    {entry.actionLabel} · {timeAgo(entry.timestamp)}
                  </p>
                </div>
              </li>
            ))}
            {!recentAudit.length ? (
              <li className="px-4 py-8 text-center text-[12px] text-muted">No audit events yet.</li>
            ) : null}
          </ul>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <Sparkles size={12} className="text-accent" />
          Interpreter: <span className="text-body">{data.aiConfigured ? data.aiProvider : 'Deterministic parser'}</span>
        </span>
        <span className="hidden h-3 w-px bg-line sm:block" />
        <span className="flex items-center gap-1.5">
          <Database size={12} className="text-info" />
          Data:{' '}
          <span className="text-body">
            {data.dataMode === 'mongodb' ? 'MongoDB' : data.dataMode === 'd1' ? 'Cloudflare D1' : 'File store (MongoDB not configured)'}
          </span>
        </span>
        <span className="hidden h-3 w-px bg-line sm:block" />
        <span className="flex items-center gap-1.5">
          <Clock3 size={12} className="text-faint" />
          Verification runs after every action, not only on HTTP 200.
        </span>
      </div>
    </div>
  )
}
