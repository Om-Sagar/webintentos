import { useMemo } from 'react'
import { Background, Controls, MarkerType, Position, ReactFlow } from '@xyflow/react'
import type { Edge, Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'

import type { PlanStep, StepStatus, VerificationStatus, WorkflowStep } from '@shared/types'
import { duration, titleCase } from '../lib/format'

interface GraphStep {
  id: string
  label: string
  description: string
  kind: PlanStep['kind']
  actionId: string | null
  dependsOn: string[]
  permission: string | null
  destructive: boolean
  status: StepStatus
  durationMs: number | null
  verification: VerificationStatus | null
  error: string | null
}

export function graphStepsFromPlan(steps: PlanStep[]): GraphStep[] {
  return steps.map((step) => ({
    ...step,
    status: 'pending' as StepStatus,
    durationMs: null,
    verification: null,
    error: null,
  }))
}

export function graphStepsFromWorkflow(steps: WorkflowStep[]): GraphStep[] {
  return steps.map((step) => ({
    id: step.id,
    label: step.label,
    description: step.description,
    kind: step.kind,
    actionId: step.actionId,
    dependsOn: step.dependsOn,
    permission: step.permission,
    destructive: step.destructive,
    status: step.status,
    durationMs: step.durationMs,
    verification: step.verification?.status ?? null,
    error: step.error?.message ?? null,
  }))
}

const statusStyles: Record<StepStatus, { ring: string; dot: string; label: string }> = {
  pending: { ring: 'border-line-strong', dot: 'bg-faint', label: 'Pending' },
  running: { ring: 'border-info/60', dot: 'bg-info pulse-dot', label: 'Running' },
  completed: { ring: 'border-ok/50', dot: 'bg-ok', label: 'Completed' },
  failed: { ring: 'border-bad/60', dot: 'bg-bad', label: 'Failed' },
  skipped: { ring: 'border-line', dot: 'bg-faint/50', label: 'Skipped' },
  awaiting_approval: { ring: 'border-warn/70', dot: 'bg-warn pulse-dot', label: 'Awaiting approval' },
}

interface StepNodeData extends Record<string, unknown> {
  step: GraphStep
}

function StepNode({ data }: { data: StepNodeData }) {
  const { step } = data
  const styles = statusStyles[step.status]
  return (
    <div
      className={`w-[228px] rounded-xl border bg-surface px-3 py-2.5 shadow-[0_14px_30px_-24px_rgba(0,0,0,0.9)] ${styles.ring}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-faint">
          <span className={`size-1.5 rounded-full ${styles.dot}`} />
          {styles.label}
        </span>
        <span className="font-mono text-[9.5px] uppercase tracking-[0.06em] text-faint">{step.kind}</span>
      </div>
      <p className="mt-1.5 text-[12px] font-medium leading-snug text-ink">{step.label}</p>
      <p className="mt-1 line-clamp-2 text-[10.5px] leading-relaxed text-muted">{step.description}</p>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-1.5 text-[9.5px] text-faint">
        <span className="truncate font-mono">{step.actionId ?? step.kind}</span>
        <span className="shrink-0">
          {step.destructive ? <span className="text-warn">destructive</span> : duration(step.durationMs)}
        </span>
      </div>
      {step.verification === 'failed' ? (
        <p className="mt-1 text-[9.5px] leading-snug text-bad">Verification failed</p>
      ) : null}
      {step.status === 'failed' && step.error ? (
        <p className="mt-1 line-clamp-2 text-[9.5px] leading-snug text-bad">{step.error}</p>
      ) : null}
    </div>
  )
}

const nodeTypes = { wios: StepNode }

export function WorkflowGraph({
  steps,
  height = 380,
  emptyHint = 'Submit an intent to generate a workflow.',
}: {
  steps: GraphStep[]
  height?: number
  emptyHint?: string
}) {
  const { nodes, edges } = useMemo(() => {
    const depth = new Map<string, number>()
    const resolve = (id: string, seen: Set<string>): number => {
      if (depth.has(id)) return depth.get(id)!
      if (seen.has(id)) return 0
      seen.add(id)
      const step = steps.find((candidate) => candidate.id === id)
      if (!step || !step.dependsOn.length) {
        depth.set(id, 0)
        return 0
      }
      const level = Math.max(...step.dependsOn.map((dependency) => resolve(dependency, seen))) + 1
      depth.set(id, level)
      return level
    }
    for (const step of steps) resolve(step.id, new Set())

    const columns = new Map<number, GraphStep[]>()
    for (const step of steps) {
      const level = depth.get(step.id) ?? 0
      columns.set(level, [...(columns.get(level) ?? []), step])
    }

    const rowCount = Math.max(1, ...[...columns.values()].map((column) => column.length))
    const graphNodes: Node[] = []
    for (const [level, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
      const offset = (rowCount - column.length) / 2
      column.forEach((step, index) => {
        graphNodes.push({
          id: step.id,
          type: 'wios',
          position: { x: level * 268, y: (index + offset) * 132 },
          data: { step },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        })
      })
    }

    const graphEdges: Edge[] = []
    for (const step of steps) {
      for (const dependency of step.dependsOn) {
        graphEdges.push({
          id: `${dependency}-${step.id}`,
          source: dependency,
          target: step.id,
          type: 'smoothstep',
          animated: step.status === 'running',
          style: {
            stroke:
              step.status === 'completed'
                ? 'var(--color-ok)'
                : step.status === 'failed'
                  ? 'var(--color-bad)'
                  : 'var(--color-line-strong)',
            strokeWidth: 1.5,
          },
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: 'var(--color-line-strong)' },
        })
      }
    }
    return { nodes: graphNodes, edges: graphEdges }
  }, [steps])

  if (!steps.length) {
    return (
      <div
        className="grid-bg flex items-center justify-center rounded-xl border border-dashed border-line px-6 text-center"
        style={{ height }}
      >
        <p className="max-w-xs text-[12.5px] leading-relaxed text-muted">{emptyHint}</p>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-canvas-2" style={{ height }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.24 }}
        minZoom={0.3}
        maxZoom={1.4}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        elementsSelectable
      >
        <Background gap={24} size={1} color="var(--grid)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  )
}

export function GraphLegend() {
  const items: { status: StepStatus; label: string }[] = [
    { status: 'pending', label: 'Pending' },
    { status: 'running', label: 'Running' },
    { status: 'completed', label: 'Completed' },
    { status: 'failed', label: 'Failed' },
    { status: 'awaiting_approval', label: 'Awaiting approval' },
    { status: 'skipped', label: 'Skipped' },
  ]
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10.5px] text-muted">
      {items.map((item) => (
        <span key={item.status} className="inline-flex items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${statusStyles[item.status].dot}`} />
          {titleCase(item.status) === 'Awaiting Approval' ? 'Awaiting approval' : item.label}
        </span>
      ))}
    </div>
  )
}
