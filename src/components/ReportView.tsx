import { useState } from 'react'
import { Download, FileSpreadsheet, Loader2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import type { ExportFormat, Report } from '@shared/types'
import { api } from '../lib/api'
import { dateTimeLabel, relativeRange } from '../lib/format'
import { useToast } from '../lib/toast'
import { Badge, Button, TableWrap, Td, Th } from './ui'

export function ReportView({ report, compact = false }: { report: Report; compact?: boolean }) {
  const toast = useToast()
  const [exporting, setExporting] = useState<ExportFormat | null>(null)

  const download = async (format: ExportFormat) => {
    setExporting(format)
    try {
      await api.download(
        `/reports/${report.id}/export?format=${format}`,
        `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`,
      )
      toast.push('success', `${format.toUpperCase()} export created and verified.`)
    } catch (error) {
      toast.push('error', (error as Error).message)
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{report.title}</h3>
          <p className="mt-1 text-[11.5px] text-muted">
            {relativeRange(report.range.start, report.range.end)} · {dateTimeLabel(report.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={Download}
            loading={exporting === 'csv'}
            onClick={() => void download('csv')}
          >
            CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={Download}
            loading={exporting === 'pdf'}
            onClick={() => void download('pdf')}
          >
            PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {report.summary.map((row) => (
          <div key={row.label} className="rounded-xl border border-line bg-canvas-2 px-3 py-2.5">
            <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-faint">{row.label}</p>
            <p className="mt-1 truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{row.value}</p>
          </div>
        ))}
      </div>

      {report.chart.length ? (
        <div className={compact ? 'h-[180px] w-full' : 'h-[220px] w-full'}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={report.chart} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--color-faint)', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--color-line)' }}
                interval="preserveStartEnd"
                minTickGap={22}
              />
              <YAxis
                tick={{ fill: 'var(--color-faint)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: 'var(--color-accent-soft)' }}
                contentStyle={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-line)',
                  borderRadius: 10,
                  fontSize: 11,
                  color: 'var(--color-ink)',
                }}
                labelStyle={{ color: 'var(--color-muted)', fontSize: 10 }}
                formatter={(value) => [Number(value).toLocaleString('en-IN'), report.type === 'sales' ? 'Revenue' : report.type === 'payments' ? 'Transactions' : 'Revenue']}
              />
              <Bar dataKey="value" fill="var(--color-accent)" radius={[4, 4, 0, 0]} maxBarSize={26} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : null}

      {report.table.rows.length ? (
        <div className="overflow-hidden rounded-xl border border-line">
          <TableWrap>
            <thead className="bg-raised">
              <tr>
                {report.table.columns.map((column) => (
                  <Th key={column}>{column}</Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.table.rows.map((row, index) => (
                <tr key={index} className="transition hover:bg-raised/60">
                  {row.map((cell, cellIndex) => (
                    <Td key={cellIndex} className={cellIndex === 0 ? 'font-medium text-ink' : ''}>
                      {cell}
                    </Td>
                  ))}
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </div>
      ) : (
        <div className="rounded-xl border border-line bg-canvas-2 px-4 py-6 text-center text-[12px] text-muted">
          No rows were produced for this range with the current records.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <FileSpreadsheet size={13} className="text-faint" />
          {report.exports.length
            ? `Exported ${report.exports.length} time${report.exports.length === 1 ? '' : 's'}`
            : 'Not exported yet'}
        </span>
        {report.exports.slice(-3).map((entry) => (
          <Badge key={`${entry.format}-${entry.createdAt}`} tone="neutral">
            {entry.format.toUpperCase()} · {entry.bytes.toLocaleString()} B
          </Badge>
        ))}
        {exporting ? (
          <span className="inline-flex items-center gap-1 text-faint">
            <Loader2 size={12} className="animate-spin" />
            writing export…
          </span>
        ) : null}
      </div>
    </div>
  )
}
