import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Clock3, CreditCard, Search, ShieldAlert, ShieldCheck } from 'lucide-react'

import type { Payment, PaymentAnalysis } from '@shared/types'
import { StatusPill } from '../components/StatusPill'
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
  StatCard,
  TableWrap,
  Td,
  Th,
  cx,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { dateLabel, dateTimeLabel, money } from '../lib/format'
import { useApi } from '../lib/useApi'
import { useAuth } from '../lib/auth'

const STATUSES = ['All', 'paid', 'failed', 'pending', 'refunded']

export function PaymentsPage() {
  const { can } = useAuth()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState<Payment | null>(null)
  const [analysis, setAnalysis] = useState<PaymentAnalysis | null>(null)
  const [investigating, setInvestigating] = useState(false)
  const [investigateError, setInvestigateError] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  const path = useMemo(() => {
    const params = new URLSearchParams()
    if (query) params.set('search', query)
    if (status !== 'All') params.set('status', status)
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    const suffix = params.toString()
    return `/payments${suffix ? `?${suffix}` : ''}`
  }, [query, status, from, to])

  const { data, loading, error, reload } = useApi<{ payments: Payment[]; scopedNote: string | null }>(path)
  const payments = data?.payments ?? []
  const summary = useMemo(() => {
    const paid = payments.filter((payment) => payment.status === 'paid')
    return {
      collected: paid.reduce((sum, payment) => sum + payment.amount, 0),
      failed: payments.filter((payment) => payment.status === 'failed').length,
      pending: payments.filter((payment) => payment.status === 'pending').length,
      refunded: payments.filter((payment) => payment.status === 'refunded').length,
    }
  }, [payments])

  const open = (payment: Payment) => {
    setSelected(payment)
    setAnalysis(null)
    setInvestigateError(null)
  }

  const investigate = async () => {
    if (!selected) return
    setInvestigating(true)
    setInvestigateError(null)
    try {
      const result = await api.get<{ analysis: PaymentAnalysis }>(`/payments/${selected.transactionId}/investigate`)
      setAnalysis(result.analysis)
    } catch (caught) {
      setInvestigateError(caught instanceof ApiError ? caught.message : 'Could not investigate this payment.')
    } finally {
      setInvestigating(false)
    }
  }

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Module"
        title="Payments"
        description="The transaction ledger behind payment intents. Failures are explained only from stored gateway fields."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Collected in view" value={money(summary.collected)} detail="Paid transactions only" icon={CreditCard} tone="ok" />
        <StatCard label="Failed" value={summary.failed} detail="Stored failure reason available" icon={AlertTriangle} tone="bad" />
        <StatCard label="Pending" value={summary.pending} detail="Awaiting customer confirmation" icon={Clock3} tone="warn" />
        <StatCard label="Refunded" value={summary.refunded} detail="Returned to the source method" icon={ShieldCheck} tone="info" />
      </div>

      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search TXN, customer, product or failure reason…"
            className="pl-9"
            aria-label="Search payments"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Payment status">
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {item === 'All' ? 'All statuses' : item}
              </option>
            ))}
          </Select>
          <Field label="From" htmlFor="payments-from" className="min-w-[130px]">
            <Input
              id="payments-from"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </Field>
          <Field label="To" htmlFor="payments-to" className="min-w-[130px]">
            <Input id="payments-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          {from || to || status !== 'All' || query ? (
            <Button
              variant="ghost"
              size="sm"
              className="self-end"
              onClick={() => {
                setFrom('')
                setTo('')
                setStatus('All')
                setSearch('')
              }}
            >
              Reset
            </Button>
          ) : null}
        </div>
      </div>

      {data?.scopedNote ? (
        <p className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-muted">
          <ShieldAlert size={12} className="text-warn" />
          {data.scopedNote}
        </p>
      ) : null}

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <p className="text-[11.5px] text-muted">
            {loading ? 'Querying payments…' : `${payments.length} transaction${payments.length === 1 ? '' : 's'}`}
          </p>
          <p className="font-mono text-[10px] text-faint">TXN · method · gateway</p>
        </div>

        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="skeleton h-11 rounded-lg" />
            ))}
          </div>
        ) : payments.length ? (
          <TableWrap>
            <thead>
              <tr>
                <Th>Transaction</Th>
                <Th>Customer</Th>
                <Th>Product</Th>
                <Th>Amount</Th>
                <Th>Method</Th>
                <Th>Status</Th>
                <Th>Failure</Th>
                <Th>Date</Th>
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr
                  key={payment.id}
                  onClick={() => open(payment)}
                  className="cursor-pointer transition hover:bg-raised/60"
                >
                  <Td className="font-mono text-[11.5px] text-ink">{payment.transactionId}</Td>
                  <Td>
                    <span className="block text-[12.5px] text-body">{payment.customerName}</span>
                    <span className="block font-mono text-[10px] text-faint">{payment.customerId}</span>
                  </Td>
                  <Td className="max-w-[170px] truncate text-muted">{payment.productName ?? '—'}</Td>
                  <Td className="font-medium text-ink">{money(payment.amount)}</Td>
                  <Td className="uppercase text-muted">{payment.method}</Td>
                  <Td>
                    <StatusPill status={payment.status} />
                  </Td>
                  <Td className={cx('max-w-[180px] truncate text-[11.5px]', payment.failureReason ? 'text-bad' : 'text-faint')}>
                    {payment.failureReason ?? '—'}
                  </Td>
                  <Td className="whitespace-nowrap text-muted">{dateLabel(payment.createdAt)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={CreditCard}
            title="No transactions match"
            description="Adjust the status, date range or search. Employees only see payments assigned to them."
            action={<Button size="sm" variant="secondary" onClick={() => { setStatus('All'); setSearch(''); setFrom(''); setTo('') }}>Clear filters</Button>}
          />
        )}
      </Card>

      <Modal
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null)
          setAnalysis(null)
        }}
        title={selected ? `Transaction ${selected.transactionId}` : 'Transaction'}
        description={selected ? `${selected.customerName} · ${dateTimeLabel(selected.createdAt)}` : undefined}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setSelected(null)
                setAnalysis(null)
              }}
            >
              Close
            </Button>
            {can('payments.investigate') && selected?.status === 'failed' ? (
              <Button icon={ShieldAlert} loading={investigating} onClick={() => void investigate()}>
                Investigate failure
              </Button>
            ) : null}
          </>
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                ['Amount', money(selected.amount)],
                ['Status', selected.status],
                ['Method', selected.method],
                ['Product', selected.productName ?? 'Unlinked'],
                ['Product id', selected.productId ?? '—'],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-line bg-canvas-2 px-3 py-2">
                  <p className="text-[9.5px] uppercase tracking-[0.1em] text-faint">{label}</p>
                  <p className="mt-0.5 truncate text-[12px] capitalize text-ink">{value}</p>
                </div>
              ))}
            </div>

            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Gateway response</p>
              <pre className="scrollbar-none mt-1 overflow-x-auto rounded-lg border border-line bg-canvas-2 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-muted">
                {selected.gatewayResponse}
              </pre>
            </div>

            {selected.failureReason ? (
              <div className="rounded-lg border border-bad/25 bg-bad-soft px-3 py-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-bad">Stored failure reason</p>
                <p className="mt-1 text-[12px] leading-relaxed text-bad">{selected.failureReason}</p>
              </div>
            ) : null}

            {investigateError ? <ErrorState message={investigateError} /> : null}

            {analysis ? (
              <div className="space-y-3 rounded-xl border border-line bg-canvas-2 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={analysis.available ? 'bad' : 'neutral'}>
                    {analysis.available ? 'Failure explained' : 'No failure information'}
                  </Badge>
                  <span className="font-mono text-[10px] text-faint">{analysis.transactionId}</span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-body">{analysis.explanation}</p>
                {analysis.reasons.length ? (
                  <ul className="space-y-1">
                    {analysis.reasons.map((reason) => (
                      <li key={reason} className="flex gap-2 text-[11.5px] text-body">
                        <span className="mt-1.5 size-1 shrink-0 rounded-full bg-bad" />
                        {reason}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="flex items-start gap-1.5 text-[10.5px] leading-relaxed text-faint">
                  <ArrowRight size={11} className="mt-0.5 shrink-0" />
                  The explanation is generated only from fields stored on this record. If nothing was recorded, the system
                  says so instead of inventing a cause.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
