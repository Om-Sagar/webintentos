import { CheckCircle2, ChevronDown, ShieldCheck, ShieldX } from 'lucide-react'

import type { WorkflowStep } from '@shared/types'
import { duration } from '../lib/format'
import { StatusPill } from './StatusPill'
import { Code } from './ui'

export function WorkflowSteps({ steps }: { steps: WorkflowStep[] }) {
  return (
    <ol className="relative space-y-2">
      {steps.map((step, index) => {
        const pending = step.status === 'pending'
        return (
          <li key={step.id} className="relative">
            <details className="group rounded-xl border border-line bg-canvas-2 transition open:border-line-strong">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2.5 px-3.5 py-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line bg-surface font-mono text-[10px] text-faint">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-ink">{step.label}</span>
                  <span className="mt-0.5 block truncate font-mono text-[10px] text-faint">
                    {step.actionId ?? step.kind}
                    {step.permission ? ` · ${step.permission}` : ''}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {step.verification ? (
                    step.verification.status === 'passed' ? (
                      <span className="hidden items-center gap-1 text-[10.5px] text-ok sm:flex">
                        <ShieldCheck size={12} /> verified
                      </span>
                    ) : step.verification.status === 'failed' ? (
                      <span className="hidden items-center gap-1 text-[10.5px] text-bad sm:flex">
                        <ShieldX size={12} /> unverified
                      </span>
                    ) : null
                  ) : null}
                  <span className="font-mono text-[10px] text-faint">{pending ? '—' : duration(step.durationMs)}</span>
                  <StatusPill status={step.status} />
                  <ChevronDown size={14} className="text-faint transition group-open:rotate-180" />
                </span>
              </summary>
              <div className="space-y-2.5 border-t border-line px-3.5 py-3 text-[11.5px] leading-relaxed">
                <p className="text-muted">{step.description}</p>
                {step.inputSummary ? (
                  <div>
                    <p className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-faint">Input</p>
                    <p className="mt-0.5 break-words font-mono text-[10.5px] text-body">{step.inputSummary}</p>
                  </div>
                ) : null}
                {step.outputSummary ? (
                  <div>
                    <p className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-faint">Output</p>
                    <p className="mt-0.5 text-body">{step.outputSummary}</p>
                  </div>
                ) : null}
                {step.verification ? (
                  <div className="rounded-lg border border-line bg-surface px-3 py-2">
                    <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                      <CheckCircle2 size={11} /> Verification
                    </p>
                    <p className="mt-1 text-[11.5px] text-body">
                      Expected: <span className="text-muted">{step.verification.expected}</span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-body">
                      Actual: <span className="text-muted">{step.verification.actual}</span>
                    </p>
                    {step.verification.detail ? (
                      <p className="mt-1 text-[11px] text-faint">{step.verification.detail}</p>
                    ) : null}
                  </div>
                ) : null}
                {step.error ? (
                  <div className="rounded-lg border border-bad/25 bg-bad-soft px-3 py-2 text-bad">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em]">{step.error.code}</p>
                    <p className="mt-1 text-[11.5px] leading-relaxed">{step.error.message}</p>
                    <p className="mt-1 text-[10.5px] opacity-80">
                      {step.error.retryable ? 'Retryable failure' : 'Not retryable without a change'}
                    </p>
                  </div>
                ) : null}
                {step.permission ? (
                  <p className="text-[10.5px] text-faint">
                    Permission <Code>{step.permission}</Code>
                  </p>
                ) : null}
                {step.destructive ? <p className="text-[10.5px] text-warn">Destructive action · needs confirmation</p> : null}
              </div>
            </details>
          </li>
        )
      })}
    </ol>
  )
}
