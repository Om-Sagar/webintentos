import { Fragment, useMemo, useState } from 'react'
import { Lock, Search, ShieldCheck } from 'lucide-react'

import type { AuditEntry } from '@shared/types'
import { StatusPill } from '../components/StatusPill'
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Select,
  TableWrap,
  Td,
  Th,
  cx,
} from '../components/ui'
import { dateTimeLabel } from '../lib/format'
import { useApi } from '../lib/useApi'

const RESULTS = ['all', 'success', 'failure', 'denied', 'pending_approval', 'cancelled']

export function AuditPage() {
  const [search, setSearch] = useState('')
  const [result, setResult] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)

  const path = useMemo(() => {
    const params = new URLSearchParams()
    if (search.trim()) params.set('search', search.trim())
    if (result !== 'all') params.set('result', result)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    const suffix = params.toString()
    return `/audit-logs${suffix ? `?${suffix}` : ''}`
  }, [search, result, from, to])

  const { data, loading, error, reload } = useApi<{ entries: AuditEntry[] }>(path)
  const entries = data?.entries ?? []

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Governance"
        title="Audit Logs"
        description="An append-only record of every intent, action, permission decision and verification result. Nothing here can be edited from the app."
        actions={
          <Badge tone="neutral">
            <Lock size={11} />
            append-only
          </Badge>
        }
      />

      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search intent, action or message…"
            className="pl-9"
            aria-label="Search audit logs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={result} onChange={(event) => setResult(event.target.value)} aria-label="Audit result" className="w-[170px]">
            {RESULTS.map((item) => (
              <option key={item} value={item}>
                {item === 'all' ? 'All results' : item.replaceAll('_', ' ')}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            aria-label="From date"
            className="w-[145px]"
          />
          <Input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            aria-label="To date"
            className="w-[145px]"
          />
          <span className="whitespace-nowrap text-[11px] text-faint">
            {loading ? 'Reading…' : `${entries.length} event${entries.length === 1 ? '' : 's'}`}
          </span>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      <Card className="overflow-hidden">
        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 7 }).map((_, index) => (
              <div key={index} className="skeleton h-11 rounded-lg" />
            ))}
          </div>
        ) : entries.length ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Action</Th>
                <Th>Intent</Th>
                <Th>Permission</Th>
                <Th>Result</Th>
                <Th>Verification</Th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <Fragment key={entry.id}>
                  <tr
                    onClick={() => setExpanded(expanded === entry.id ? null : entry.id)}
                    className={cx(
                      'cursor-pointer transition hover:bg-raised/60',
                      expanded === entry.id && 'bg-raised/60',
                    )}
                  >
                    <Td className="whitespace-nowrap text-muted">{dateTimeLabel(entry.timestamp)}</Td>
                    <Td>
                      <span className="block text-[12px] text-body">{entry.actionLabel}</span>
                      <span className="block font-mono text-[9.5px] text-faint">{entry.actionId ?? '—'}</span>
                    </Td>
                    <Td className="max-w-[280px] truncate text-muted">{entry.intent}</Td>
                    <Td>
                      {entry.permission ? (
                        <span className={entry.permission.granted ? 'text-ok' : 'text-bad'}>
                          {entry.permission.key ?? '—'} {entry.permission.granted ? 'granted' : 'denied'}
                        </span>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </Td>
                    <Td>
                      <StatusPill status={entry.result} />
                    </Td>
                    <Td>
                      <StatusPill status={entry.verification} />
                    </Td>
                  </tr>
                  {expanded === entry.id ? (
                    <tr className="bg-canvas-2">
                      <td colSpan={6} className="border-b border-line px-4 py-3">
                        <div className="grid gap-3 lg:grid-cols-2">
                          <div>
                            <p className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-faint">Message</p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-body">{entry.message}</p>
                            {entry.error ? (
                              <p className="mt-1 rounded-md border border-bad/25 bg-bad-soft px-2 py-1 font-mono text-[10.5px] text-bad">
                                {entry.error}
                              </p>
                            ) : null}
                            {entry.workflowId ? (
                              <p className="mt-1.5 font-mono text-[10px] text-faint">
                                workflow{' '}
                                <a href={`/workflows/${entry.workflowId}`} className="text-accent hover:text-ink">
                                  {entry.workflowId}
                                </a>
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <p className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-faint">Parameters</p>
                            <pre className="scrollbar-none mt-1 max-h-[140px] overflow-auto rounded-lg border border-line bg-surface p-2 font-mono text-[10px] leading-relaxed text-muted">
                              {JSON.stringify(entry.params, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title="No audit events match"
            description="Change the filters. Denied actions are recorded here too, including permission rejections."
          />
        )}
      </Card>

      <p className="flex items-center gap-1.5 px-1 text-[10.5px] text-faint">
        <Lock size={11} />
        Records are appended after permission checks, executions and verification. There is no delete endpoint.
      </p>
    </div>
  )
}
