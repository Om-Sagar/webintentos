import type {
  AuditEntry,
  Payment,
  PermissionKey,
  PermissionRecord,
  Product,
  Report,
  Role,
  SessionUser,
  Workflow,
} from '../../shared/types'

export interface UserRecord extends SessionUser {
  passwordHash: string
  createdAt: string
}

export type CollectionPatch<T> = Partial<Omit<T, 'id'>>

export interface Repo {
  driver: 'mongodb' | 'file' | 'd1'
  detail: string
  init(): Promise<void>
  close(): Promise<void>
  users: {
    findByEmail(email: string): Promise<UserRecord | null>
    findById(id: string): Promise<UserRecord | null>
    create(user: UserRecord): Promise<UserRecord>
    list(): Promise<UserRecord[]>
  }
  products: {
    list(): Promise<Product[]>
    findById(id: string): Promise<Product | null>
    findByIds(ids: string[]): Promise<Product[]>
    create(product: Product): Promise<Product>
    update(id: string, patch: CollectionPatch<Product>): Promise<Product | null>
    remove(id: string): Promise<boolean>
  }
  payments: {
    list(): Promise<Payment[]>
    findById(id: string): Promise<Payment | null>
    findByTransactionId(transactionId: string): Promise<Payment | null>
    create(payment: Payment): Promise<Payment>
    removeAll(): Promise<number>
  }
  reports: {
    list(): Promise<Report[]>
    findById(id: string): Promise<Report | null>
    create(report: Report): Promise<Report>
    update(id: string, patch: CollectionPatch<Report>): Promise<Report | null>
  }
  workflows: {
    list(): Promise<Workflow[]>
    findById(id: string): Promise<Workflow | null>
    create(workflow: Workflow): Promise<Workflow>
    update(id: string, patch: CollectionPatch<Workflow>): Promise<Workflow | null>
  }
  audit: {
    list(): Promise<AuditEntry[]>
    create(entry: AuditEntry): Promise<AuditEntry>
  }
  permissions: {
    list(): Promise<PermissionRecord[]>
    find(role: Role, permission: PermissionKey): Promise<PermissionRecord | null>
    upsert(role: Role, permission: PermissionKey, allowed: boolean): Promise<PermissionRecord>
  }
  counts(): Promise<{ users: number; products: number; payments: number; workflows: number }>
}
