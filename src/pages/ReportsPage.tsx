import { useEffect, useMemo, useState } from 'react'
import { CalendarRange, FileBarChart, Plus, Sparkles } from 'lucide-react'

import type { Report, ReportType } from '@shared/types'
import { ReportView } from '../components/ReportView'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  cx,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { dateLabel, relativeRange, timeAgo, titleCase } from '../lib/format'
import { useApi } from '../lib/useApi'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'

function monthBounds(offset: number): { start: string; end: string } {
  const now = new Date()
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 0))
  return { start: first.toISOString().slice(0, 10), end: last.toISOString().slice(0, 10) }
}

export function ReportsPage() {
  const { can } = useAuth()
  const toast = useToast()
  const { data, loading, error, reload } = useApi<{ reports: Report[] }>('/reports')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [type, setType] = useState<ReportType>('sales')
  const [start, setStart] = useState(monthBounds(-1).start)
  const [end, setEnd] = useState(monthBounds(-1).end)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const reports = data?.reports ?? []
  const selected = useMemo(
    () => reports.find((report) => report.id === selectedId) ?? reports[0] ?? null,
    [reports, selectedId],
  )

  useEffect(() => {
    if (reports.length && !reports.some((report) => report.id === selectedId)) {
      setSelectedId(reports[0].id)
    }
  }, [reports, selectedId])

  const generate = async () => {
    if (!start || !end || start > end) {
      setFormError('Choose a start date on or before the end date.')
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      const result = await api.post<{ report: Report }>('/reports/generate', { type, start, end })
      toast.push('success', 'Report generated from real records and verified.')
      setCreating(false)
      setSelectedId(result.report.id)
      reload()
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'Could not generate the report.')
    } finally {
      setBusy(false)
    }
  }

  const quickRange = (offset: number) => {
    const bounds = monthBounds(offset)
    setStart(bounds.start)
    setEnd(bounds.end)
  }

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Module"
        title="Reports"
        description="Sales, payment and product-performance reports aggregated from the transaction ledger and persisted with a verified export history."
        actions={
          can('reports.generate') ? (
            <Button icon={Plus} onClick={() => setCreating(true)}>
              Generate report
            </Button>
          ) : undefined
        }
      />

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      {loading && !data ? (
        <Card className="p-6">
          <Spinner label="Loading reports…" />
        </Card>
      ) : reports.length ? (
        <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <h2 className="text-[12.5px] font-semibold text-ink">Generated reports</h2>
              <p className="mt-0.5 text-[11px] text-muted">{reports.length} persisted report{reports.length === 1 ? '' : 's'}</p>
            </div>
            <ul className="max-h-[560px] divide-y divide-line overflow-y-auto">
              {reports.map((report) => (
                <li key={report.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(report.id)}
                    className={cx(
                      'block w-full px-4 py-3 text-left transition',
                      selected?.id === report.id ? 'bg-accent-soft' : 'hover:bg-raised',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={report.type === 'sales' ? 'accent' : report.type === 'payments' ? 'info' : 'warn'}>
                        {titleCase(report.type)}
                      </Badge>
                      <span className="text-[9.5px] text-faint">{timeAgo(report.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-body">{report.title}</p>
                    <p className="mt-1 text-[10px] text-faint">{relativeRange(report.range.start, report.range.end)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-4 sm:p-5">
            {selected ? (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-line pb-3">
                  <Badge tone="neutral">
                    <FileBarChart size={11} />
                    {selected.id}
                  </Badge>
                  <span className="text-[10.5px] text-faint">created {timeAgo(selected.createdAt)}</span>
                  {selected.workflowId ? (
                    <span className="font-mono text-[10px] text-faint">workflow {selected.workflowId}</span>
                  ) : (
                    <span className="text-[10px] text-faint">from the Reports module</span>
                  )}
                </div>
                <ReportView report={selected} />
              </>
            ) : (
              <EmptyState icon={FileBarChart} title="Select a report" description="Choose a report from the list to inspect its figures." />
            )}
          </Card>
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={FileBarChart}
            title="No reports yet"
            description="Generate a report from real transactions. Or ask in the Intent Workspace: “Generate last month’s sales report”."
            action={
              can('reports.generate') ? (
                <Button size="sm" icon={Sparkles} onClick={() => setCreating(true)}>
                  Generate the first report
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Generate report"
        description="The server aggregates stored payments in the selected range, saves the report and verifies its totals before returning."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button icon={FileBarChart} loading={busy} onClick={() => void generate()}>
              Generate
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Report type" htmlFor="report-type" className="sm:col-span-2">
            <Select
              id="report-type"
              value={type}
              onChange={(event) => setType(event.target.value as ReportType)}
            >
              <option value="sales">Sales report — revenue, units and product mix</option>
              <option value="payments">Payment report — statuses, failures and reasons</option>
              <option value="products">Product performance — products ranked by revenue</option>
            </Select>
          </Field>
          <Field label="Start date" htmlFor="report-start">
            <Input id="report-start" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
          </Field>
          <Field label="End date" htmlFor="report-end">
            <Input id="report-end" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 text-[10.5px] text-faint">
                <CalendarRange size={12} /> quick ranges
              </span>
              <Button size="sm" variant="secondary" onClick={() => quickRange(-1)}>
                Last month
              </Button>
              <Button size="sm" variant="secondary" onClick={() => quickRange(0)}>
                This month
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const now = new Date()
                  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29))
                  setStart(from.toISOString().slice(0, 10))
                  setEnd(now.toISOString().slice(0, 10))
                }}
              >
                Last 30 days
              </Button>
            </div>
            <p className="mt-2 text-[10.5px] leading-relaxed text-faint">
              {start && end ? `${dateLabel(start)} → ${dateLabel(end)}` : 'Choose a date range.'} Employees aggregate only
              their assigned payments.
            </p>
          </div>
        </div>
        {formError ? (
          <p className="mt-3 rounded-lg border border-bad/25 bg-bad-soft px-3 py-2 text-[11.5px] text-bad">{formError}</p>
        ) : null}
      </Modal>
    </div>
  )
}
