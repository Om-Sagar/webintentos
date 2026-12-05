import { Link } from 'react-router-dom'
import { ArrowRight, CreditCard, FileBarChart, Package, ShieldAlert, Trash2 } from 'lucide-react'

import type { WorkflowResult } from '@shared/types'
import { money } from '../lib/format'
import { ReportView } from './ReportView'
import { Badge, TableWrap, Td, Th } from './ui'

export function ResultView({ result }: { result: WorkflowResult }) {
  return (
    <div className="space-y-4">
      {result.summary ? <p className="text-[12.5px] leading-relaxed text-body">{result.summary}</p> : null}

      {result.analysis ? (
        <div className="space-y-3 rounded-xl border border-line bg-canvas-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
              <ShieldAlert size={15} className="text-warn" />
              {result.analysis.transactionId}
            </p>
            <Badge tone={result.analysis.available ? 'bad' : 'neutral'}>
              {result.analysis.status}
            </Badge>
          </div>
          <p className="text-[12.5px] leading-relaxed text-body">{result.analysis.explanation}</p>
          {result.analysis.reasons.length ? (
            <ul className="space-y-1">
              {result.analysis.reasons.map((reason) => (
                <li key={reason} className="flex gap-2 text-[12px] text-body">
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-bad" />
                  {reason}
                </li>
              ))}
            </ul>
          ) : null}
          <div>
            <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.08em] text-faint">Stored gateway response</p>
            <pre className="scrollbar-none overflow-x-auto rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[10.5px] leading-relaxed text-muted">
              {result.analysis.gatewayResponse}
            </pre>
          </div>
          {result.analysis.available ? (
            <Link
              to="/payments?search=TXN"
              className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-accent transition hover:text-ink"
            >
              <CreditCard size={13} />
              Open the payments ledger
              <ArrowRight size={12} />
            </Link>
          ) : null}
        </div>
      ) : null}

      {result.comparison ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {result.comparison.best.map((best) => (
              <Badge key={best.label} tone="accent">
                {best.label}: {best.productName} · {best.value}
              </Badge>
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-line">
            <TableWrap>
              <thead className="bg-raised">
                <tr>
                  <Th>Attribute</Th>
                  {result.comparison.products.map((product) => (
                    <Th key={product.id}>{product.name}</Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.comparison.rows.map((row) => (
                  <tr key={row.label} className="transition hover:bg-raised/60">
                    <Td className="font-medium text-ink">{row.label}</Td>
                    {row.values.map((value, index) => (
                      <Td key={index}>{value}</Td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
          <Link to="/products" className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-accent hover:text-ink">
            <Package size={13} />
            Back to the catalog
            <ArrowRight size={12} />
          </Link>
        </div>
      ) : null}

      {result.report ? (
        <div className="rounded-xl border border-line bg-canvas-2 p-4">
          <div className="mb-3 flex items-center gap-2">
            <FileBarChart size={15} className="text-accent" />
            <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">Generated report</span>
            <Link to="/reports" className="ml-auto text-[11px] font-medium text-accent hover:text-ink">
              Reports
            </Link>
          </div>
          <ReportView report={result.report} compact />
        </div>
      ) : null}

      {result.payments && !result.report ? (
        <div className="overflow-hidden rounded-xl border border-line">
          <TableWrap>
            <thead className="bg-raised">
              <tr>
                <Th>Transaction</Th>
                <Th>Customer</Th>
                <Th>Amount</Th>
                <Th>Status</Th>
                <Th>Date</Th>
              </tr>
            </thead>
            <tbody>
              {result.payments.map((payment) => (
                <tr key={payment.id} className="transition hover:bg-raised/60">
                  <Td className="font-mono text-[11.5px] text-ink">{payment.transactionId}</Td>
                  <Td>{payment.customerName}</Td>
                  <Td>{money(payment.amount)}</Td>
                  <Td>
                    <Badge tone={payment.status === 'failed' ? 'bad' : payment.status === 'paid' ? 'ok' : 'warn'}>
                      {payment.status}
                    </Badge>
                  </Td>
                  <Td className="text-muted">{new Date(payment.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</Td>
                </tr>
              ))}
              {!result.payments.length ? (
                <tr>
                  <Td className="text-center text-muted" >No transactions matched.</Td>
                </tr>
              ) : null}
            </tbody>
          </TableWrap>
        </div>
      ) : null}

      {result.products && !result.comparison && !result.report ? (
        <div className="overflow-hidden rounded-xl border border-line">
          <TableWrap>
            <thead className="bg-raised">
              <tr>
                <Th>Product</Th>
                <Th>Brand</Th>
                <Th>Price</Th>
                <Th>RAM</Th>
                <Th>Processor</Th>
              </tr>
            </thead>
            <tbody>
              {result.products.map((product) => (
                <tr key={product.id} className="transition hover:bg-raised/60">
                  <Td className="font-medium text-ink">{product.name}</Td>
                  <Td>{product.brand}</Td>
                  <Td>{money(product.price)}</Td>
                  <Td>{product.ram}</Td>
                  <Td>{product.processor}</Td>
                </tr>
              ))}
              {!result.products.length ? (
                <tr>
                  <Td className="text-center text-muted">No products matched.</Td>
                </tr>
              ) : null}
            </tbody>
          </TableWrap>
        </div>
      ) : null}

      {result.export ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ok/25 bg-ok-soft px-4 py-3 text-[12px] text-ok">
          <FileBarChart size={15} />
          <span>
            {result.export.format.toUpperCase()} export written · {result.export.bytes.toLocaleString()} bytes
          </span>
          <span className="font-mono text-[10.5px] opacity-80">{result.export.fileName}</span>
        </div>
      ) : null}

      {result.deleted !== null && result.deleted !== undefined ? (
        <div className="flex items-center gap-2 rounded-xl border border-bad/25 bg-bad-soft px-4 py-3 text-[12px] text-bad">
          <Trash2 size={15} />
          {result.deleted} record{result.deleted === 1 ? '' : 's'} deleted and verified gone.
        </div>
      ) : null}
    </div>
  )
}
