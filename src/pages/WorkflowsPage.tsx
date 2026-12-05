import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, GitBranch, Search } from 'lucide-react'

import { StatusPill } from '../components/StatusPill'
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Select,
  TableWrap,
  Td,
  Th,
} from '../components/ui'
import { duration, timeAgo } from '../lib/format'
import { useApi } from '../lib/useApi'

const STATUSES = ['all', 'completed', 'failed', 'blocked', 'awaiting_approval', 'running', 'cancelled']

export function WorkflowsPage() {
  const [params, setParams] = useSearchParams()
  const initialStatus = params.get('status') ?? 'all'
  const [status, setStatus] = useState(initialStatus)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    setStatus(initialStatus)
  }, [initialStatus])

  const path = useMemo(() => {
    const queryParams = new URLSearchParams()
    if (status !== 'all') queryParams.set('status', status)
    if (query) queryParams.set('search', query)
    const suffix = queryParams.toString()
    return `/workflows${suffix ? `?${suffix}` : ''}`
  }, [status, query])

  const { data, loading, error, reload } = useApi<{ workflows: import('@shared/types').WorkflowSummary[] }>(path)
  const workflows = data?.workflows ?? []

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Execution layer"
        title="Workflow History"
        description="Every intent execution, its plan, verification and audit trail. Open a workflow to inspect or recover it."
      />

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search request, intent or workflow id…"
            className="pl-9"
            aria-label="Search workflows"
          />
        </div>
        <Select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value)
            if (event.target.value === 'all') setParams({}, { replace: true })
            else setParams({ status: event.target.value }, { replace: true })
          }}
          aria-label="Workflow status"
          className="sm:w-[210px]"
        >
          {STATUSES.map((item) => (
            <option key={item} value={item}>
              {item === 'all' ? 'All statuses' : item.replaceAll('_', ' ')}
            </option>
          ))}
        </Select>
        <span className="whitespace-nowrap text-[11px] text-faint">
          {loading ? 'Querying…' : `${workflows.length} workflow${workflows.length === 1 ? '' : 's'}`}
        </span>
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="skeleton h-12 rounded-lg" />
            ))}
          </div>
        ) : workflows.length ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Request</Th>
                <Th>Status</Th>
                <Th>Steps</Th>
                <Th>Verification</Th>
                <Th>Duration</Th>
                <Th>When</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {workflows.map((workflow) => (
                <tr key={workflow.id} className="transition hover:bg-raised/60">
                  <Td className="max-w-[320px]">
                    <Link to={`/workflows/${workflow.id}`} className="block">
                      <span className="block truncate font-medium text-ink">{workflow.request}</span>
                      <span className="mt-0.5 block truncate font-mono text-[10px] text-faint">
                        {workflow.intent} · {workflow.id}
                      </span>
                    </Link>
                  </Td>
                  <Td>
                    <StatusPill status={workflow.status} />
                  </Td>
                  <Td className="font-mono text-[11px] text-muted">
                    {workflow.completedSteps}/{workflow.stepCount}
                  </Td>
                  <Td>
                    <StatusPill status={workflow.verification} />
                  </Td>
                  <Td className="font-mono text-[11px] text-muted">{duration(workflow.durationMs)}</Td>
                  <Td className="whitespace-nowrap text-muted">{timeAgo(workflow.createdAt)}</Td>
                  <Td>
                    <Link
                      to={`/workflows/${workflow.id}`}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-ink"
                    >
                      Open <ArrowUpRight size={11} />
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={GitBranch}
            title="No workflows match"
            description="Nothing has been executed with those filters yet. Clear them or start a new intent."
            action={<Button size="sm" onClick={() => { setStatus('all'); setSearch(''); setParams({}, { replace: true }) }}>Clear filters</Button>}
          />
        )}
      </Card>
    </div>
  )
}
