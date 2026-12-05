import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'

import type { AuditEntry, Payment, PermissionRecord, Product, Report, Role, Workflow } from '../../shared/types'
import type { CollectionPatch, Repo, UserRecord } from './types'

interface DbFile {
  users: UserRecord[]
  products: Product[]
  payments: Payment[]
  reports: Report[]
  workflows: Workflow[]
  audit: AuditEntry[]
  permissions: PermissionRecord[]
}

const EMPTY: DbFile = {
  users: [],
  products: [],
  payments: [],
  reports: [],
  workflows: [],
  audit: [],
  permissions: [],
}

/**
 * The zero-configuration fallback when MONGODB_URI is not set: a small
 * JSON document store with the same repository interface as MongoDB.
 * It is a real persistent store (writes are flushed to disk), clearly
 * labelled as the file driver in the UI and API status.
 */
export class FileRepo implements Repo {
  driver = 'file' as const
  detail = 'File store · server/.data/db.json'
  private path: string
  private data: DbFile = structuredClone(EMPTY)
  private queue: Promise<void> = Promise.resolve()

  constructor() {
    // Serverless hosts (Vercel) mount the project read-only, so the store lives
    // in the temporary directory there. FILE_STORE_DIR overrides both.
    const override = process.env.FILE_STORE_DIR?.trim()
    const base = override
      ? resolve(override)
      : process.env.VERCEL
        ? resolve(tmpdir(), 'webintentos')
        : resolve(process.cwd(), 'server/.data')
    this.path = resolve(base, 'db.json')
  }

  async init() {
    try {
      const raw = await readFile(this.path, 'utf8')
      this.data = { ...structuredClone(EMPTY), ...(JSON.parse(raw) as Partial<DbFile>) }
    } catch {
      this.data = structuredClone(EMPTY)
    }
    this.detail = `File store · ${this.path}`
  }

  async close() {
    await this.queue
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.data, null, 2)
    this.queue = this.queue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true })
      const tmp = `${this.path}.${process.pid}.tmp`
      await writeFile(tmp, snapshot, 'utf8')
      await rename(tmp, this.path)
    })
    return this.queue
  }

  private async write<T>(mutate: (db: DbFile) => T): Promise<T> {
    const result = mutate(this.data)
    await this.persist()
    return result
  }

  users = {
    findByEmail: async (email: string) =>
      this.data.users.find((u) => u.email === email.toLowerCase()) ?? null,
    findById: async (id: string) => this.data.users.find((u) => u.id === id) ?? null,
    create: async (user: UserRecord) =>
      this.write((db) => {
        db.users.push(user)
        return user
      }),
    list: async () => this.data.users,
  }

  products = {
    list: async () => this.data.products,
    findById: async (id: string) => this.data.products.find((p) => p.id === id) ?? null,
    findByIds: async (ids: string[]) => this.data.products.filter((p) => ids.includes(p.id)),
    create: async (product: Product) =>
      this.write((db) => {
        db.products.push(product)
        return product
      }),
    update: async (id: string, patch: CollectionPatch<Product>) =>
      this.write((db) => {
        const index = db.products.findIndex((p) => p.id === id)
        if (index === -1) return null
        const next = { ...db.products[index], ...patch, id }
        db.products[index] = next
        return next
      }),
    remove: async (id: string) =>
      this.write((db) => {
        const before = db.products.length
        db.products = db.products.filter((p) => p.id !== id)
        return db.products.length < before
      }),
  }

  payments = {
    list: async () => this.data.payments,
    findById: async (id: string) => this.data.payments.find((p) => p.id === id) ?? null,
    findByTransactionId: async (transactionId: string) =>
      this.data.payments.find((p) => p.transactionId === transactionId) ?? null,
    create: async (payment: Payment) =>
      this.write((db) => {
        db.payments.push(payment)
        return payment
      }),
    removeAll: async () =>
      this.write((db) => {
        const count = db.payments.length
        db.payments = []
        return count
      }),
  }

  reports = {
    list: async () => this.data.reports,
    findById: async (id: string) => this.data.reports.find((r) => r.id === id) ?? null,
    create: async (report: Report) =>
      this.write((db) => {
        db.reports.unshift(report)
        return report
      }),
    update: async (id: string, patch: CollectionPatch<Report>) =>
      this.write((db) => {
        const index = db.reports.findIndex((r) => r.id === id)
        if (index === -1) return null
        const next = { ...db.reports[index], ...patch, id }
        db.reports[index] = next
        return next
      }),
  }

  workflows = {
    list: async () => [...this.data.workflows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    findById: async (id: string) => this.data.workflows.find((w) => w.id === id) ?? null,
    create: async (workflow: Workflow) =>
      this.write((db) => {
        db.workflows.unshift(workflow)
        return workflow
      }),
    update: async (id: string, patch: CollectionPatch<Workflow>) =>
      this.write((db) => {
        const index = db.workflows.findIndex((w) => w.id === id)
        if (index === -1) return null
        const next = { ...db.workflows[index], ...patch, id }
        db.workflows[index] = next
        return next
      }),
  }

  audit = {
    list: async () =>
      [...this.data.audit].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    create: async (entry: AuditEntry) =>
      this.write((db) => {
        db.audit.unshift(entry)
        return entry
      }),
  }

  permissions = {
    list: async () => this.data.permissions,
    find: async (role: Role, permission: PermissionRecord['permission']) =>
      this.data.permissions.find((p) => p.role === role && p.permission === permission) ?? null,
    upsert: async (role: Role, permission: PermissionRecord['permission'], allowed: boolean) =>
      this.write((db) => {
        const existing = db.permissions.find((p) => p.role === role && p.permission === permission)
        if (existing) {
          existing.allowed = allowed
          return existing
        }
        const record: PermissionRecord = {
          id: `perm_${role}_${permission.replace('.', '_')}_${randomUUID().slice(0, 4)}`,
          role,
          permission,
          allowed,
        }
        db.permissions.push(record)
        return record
      }),
  }

  async counts() {
    return {
      users: this.data.users.length,
      products: this.data.products.length,
      payments: this.data.payments.length,
      workflows: this.data.workflows.length,
    }
  }
}
