// Contracts shared by the React client and the Express backend.

export type Role = 'admin' | 'manager' | 'employee'

export interface SessionUser {
  id: string
  name: string
  email: string
  role: Role
}

export type PermissionKey =
  | 'products.read'
  | 'products.write'
  | 'products.delete'
  | 'payments.read'
  | 'payments.investigate'
  | 'payments.delete'
  | 'reports.read'
  | 'reports.generate'
  | 'reports.export'
  | 'workflows.read'
  | 'audit.read'
  | 'permissions.manage'

export interface PermissionRecord {
  id: string
  role: Role
  permission: PermissionKey
  allowed: boolean
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock'

export interface Product {
  id: string
  name: string
  brand: string
  category: string
  price: number
  ram: string
  processor: string
  storage: string
  description: string
  stockStatus: StockStatus
  createdAt: string
  updatedAt: string
}

export type PaymentStatus = 'paid' | 'failed' | 'pending' | 'refunded'
export type PaymentMethod = 'card' | 'upi' | 'netbanking' | 'wallet'

export interface Payment {
  id: string
  transactionId: string
  customerId: string
  customerName: string
  amount: number
  currency: 'INR'
  method: PaymentMethod
  status: PaymentStatus
  gatewayResponse: string
  failureReason: string | null
  createdAt: string
  productId: string | null
  productName: string | null
  assignedTo: string | null
}

export interface TableData {
  columns: string[]
  rows: (string | number)[][]
}

export type ReportType = 'sales' | 'payments' | 'products'
export type ExportFormat = 'csv' | 'pdf'

export interface ReportExport {
  format: ExportFormat
  createdAt: string
  bytes: number
  fileName: string
}

export interface Report {
  id: string
  type: ReportType
  title: string
  range: { start: string; end: string }
  generatedBy: { id: string; name: string; role: Role }
  createdAt: string
  workflowId: string | null
  summary: { label: string; value: string }[]
  chart: { label: string; value: number }[]
  table: TableData
  exports: ReportExport[]
}

export interface ComparisonResult {
  products: Product[]
  rows: { label: string; values: (string | number)[] }[]
  best: { label: string; productId: string; productName: string; value: string }[]
}

export interface PaymentAnalysis {
  transactionId: string
  available: boolean
  reasons: string[]
  explanation: string
  gatewayResponse: string
  status: PaymentStatus
}

/* ---------------------------------- Intent --------------------------------- */

export interface IntentInterpretation {
  intent: string
  entity: 'products' | 'payments' | 'reports' | 'unknown'
  operation: string
  filters: Record<string, unknown>
  requiredActions: string[]
  requiresClarification: boolean
  clarificationQuestion: string | null
  destructive: boolean
  source: 'llm' | 'deterministic'
  confidence: number
  explanation: string
}

/* -------------------------------- Workflows -------------------------------- */

export type StepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'awaiting_approval'

export type WorkflowStatus =
  | 'running'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'blocked'
  | 'cancelled'

export type VerificationStatus = 'pending' | 'passed' | 'failed' | 'not_run'

export interface Verification {
  status: VerificationStatus
  expected: string
  actual: string
  detail: string
  checkedAt: string | null
}

export interface StepError {
  code: string
  message: string
  retryable: boolean
}

export interface WorkflowStep {
  id: string
  label: string
  description: string
  kind: 'permission' | 'action' | 'verify' | 'audit'
  actionId: string | null
  dependsOn: string[]
  status: StepStatus
  permission: PermissionKey | null
  destructive: boolean
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  inputSummary: string | null
  outputSummary: string | null
  error: StepError | null
  verification: Verification | null
  result: unknown
  /** How many times the step ran, including automatic retries. */
  attempts?: number
}

export interface WorkflowResult {
  summary: string
  table: TableData | null
  comparison: ComparisonResult | null
  products: Product[] | null
  payments: Payment[] | null
  report: Report | null
  export: { fileName: string; format: ExportFormat; bytes: number; reportId: string } | null
  deleted: number | null
  analysis: PaymentAnalysis | null
}

export interface Workflow {
  id: string
  request: string
  interpretation: IntentInterpretation
  steps: WorkflowStep[]
  status: WorkflowStatus
  createdBy: SessionUser
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  verification: Verification
  result: WorkflowResult | null
  awaitingStepId: string | null
  error: StepError | null
}

export interface WorkflowSummary {
  id: string
  request: string
  intent: string
  status: WorkflowStatus
  createdBy: { name: string; email: string; role: Role }
  createdAt: string
  durationMs: number | null
  stepCount: number
  completedSteps: number
  verification: VerificationStatus
  error: string | null
}

/* ---------------------------------- Audit ---------------------------------- */

export type AuditResult = 'success' | 'failure' | 'denied' | 'pending_approval' | 'cancelled'

export interface AuditEntry {
  id: string
  timestamp: string
  userId: string
  userEmail: string
  role: Role
  intent: string
  actionId: string | null
  actionLabel: string
  workflowId: string | null
  params: Record<string, unknown>
  permission: { key: PermissionKey | null; granted: boolean } | null
  result: AuditResult
  message: string
  verification: VerificationStatus
  error: string | null
}

/* --------------------------------- Overview -------------------------------- */

export interface Overview {
  stats: {
    workflows: number
    completed: number
    failed: number
    blocked: number
    awaitingApproval: number
    actions: number
    /** Workflows that actually ran: completed + failed. Blocked and cancelled are excluded. */
    attempted: number
    successRate: number
    avgDurationMs: number
  }
  activity: { label: string; workflows: number; actions: number }[]
  outcomes: { label: string; value: number }[]
  recentWorkflows: WorkflowSummary[]
  recentAudit: AuditEntry[]
  dataMode: 'mongodb' | 'file' | 'd1'
  aiConfigured: boolean
  aiProvider: string
}

/* ----------------------------------- API ----------------------------------- */

export interface PlanStep {
  id: string
  label: string
  description: string
  kind: 'permission' | 'action' | 'verify' | 'audit'
  actionId: string | null
  dependsOn: string[]
  permission: PermissionKey | null
  destructive: boolean
}

export interface PlanResponse {
  interpretation: IntentInterpretation
  steps: PlanStep[]
  permissions: { key: PermissionKey; granted: boolean }[]
  requiresClarification: boolean
  clarificationQuestion: string | null
  blocked: boolean
  destructive: boolean
}

export interface ExecuteResponse {
  workflow: Workflow | null
  clarification: string | null
}

export interface MeResponse {
  user: SessionUser
  permissions: PermissionKey[]
}

export interface SettingsStatus {
  ai: { configured: boolean; provider: string; model: string }
  database: { driver: 'mongodb' | 'file' | 'd1'; connected: boolean; detail: string }
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown }
}
