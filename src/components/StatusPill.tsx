import { Badge } from './ui'
import type { BadgeTone } from './ui'
import type { StepStatus, VerificationStatus, WorkflowStatus } from '@shared/types'
import { titleCase } from '../lib/format'

type AnyStatus =
  | WorkflowStatus
  | StepStatus
  | VerificationStatus
  | 'success'
  | 'failure'
  | 'denied'
  | 'pending_approval'
  | 'paid'
  | 'refunded'
  | 'in_stock'
  | 'low_stock'
  | 'out_of_stock'

function toneFor(status: AnyStatus): BadgeTone {
  switch (status) {
    case 'completed':
    case 'paid':
    case 'passed':
    case 'success':
    case 'in_stock':
      return 'ok'
    case 'running':
      return 'info'
    case 'awaiting_approval':
    case 'pending':
    case 'pending_approval':
    case 'low_stock':
      return 'warn'
    case 'failed':
    case 'blocked':
    case 'denied':
    case 'failure':
    case 'out_of_stock':
      return 'bad'
    case 'refunded':
      return 'info'
    default:
      return 'neutral'
  }
}

export function StatusPill({ status, label }: { status: AnyStatus; label?: string }) {
  return (
    <Badge tone={toneFor(status)}>
      <span className="size-1.5 rounded-full bg-current" />
      {label ?? titleCase(status)}
    </Badge>
  )
}

export function statusTone(status: AnyStatus): BadgeTone {
  return toneFor(status)
}
