import type {
  AuditEntry,
  Payment,
  PermissionRecord,
  Product,
  Report,
  Role,
  Workflow,
} from '../../shared/types'
import type { SeedPayload } from '../seed'
import type { CollectionPatch, Repo, UserRecord } from './types'

/**
 * Minimal structural types for the D1 binding, so this driver does not need
 * the Workers type package at build time.
 */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>
  all<T = unknown>(): Promise<{ results: T[] }>
  first<T = unknown>(): Promise<T | null>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown>
}

interface DocRow {
  doc: string
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, transaction_id TEXT, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS permissions (id TEXT PRIMARY KEY, role TEXT NOT NULL, permission TEXT NOT NULL, allowed INTEGER NOT NULL, doc TEXT NOT NULL)',
  'CREATE UNIQUE INDEX IF NOT EXISTS permissions_role_key ON permissions (role, permission)',
  'CREATE INDEX IF NOT EXISTS users_email_idx ON users (email)',
  'CREATE INDEX IF NOT EXISTS payments_txn_idx ON payments (transaction_id)',
]

const parse = <T>(row: DocRow | null): T | null => (row ? (JSON.parse(row.doc) as T) : null)
const parseAll = <T>(rows: DocRow[]): T[] => rows.map((row) => JSON.parse(row.doc) as T)

/**
 * The hosted driver: the same repository contract as the file and Mongo
 * drivers, backed by Cloudflare D1 (SQLite). Each record is stored as a JSON
 * document next to the columns used for lookups, which keeps the engine's
 * filtering semantics identical across drivers.
 */
export class D1Repo implements Repo {
  driver = 'd1' as const
  detail = 'Cloudflare D1 · SQLite document store'
  private ready: Promise<void> | null = null

  constructor(private db: D1Database) {}

  async init(): Promise<void> {
    const statements = SCHEMA.map((query) => this.db.prepare(query))
    for (const statement of statements) await statement.run()
  }

  private async ensure(): Promise<void> {
    if (!this.ready) this.ready = this.init()
    await this.ready
  }

  async close(): Promise<void> {
    // D1 is stateless per request; nothing to release.
  }

  /**
   * Writes the demo workspace in batched statements. A Worker invocation has a
   * limited subrequest budget, so one row per round trip would risk leaving a
   * half-seeded database behind.
   */
  async batchSeed(payload: SeedPayload): Promise<void> {
    await this.ensure()
    const statements: D1PreparedStatement[] = []

    for (const user of payload.users) {
      statements.push(
        this.db.prepare('INSERT OR REPLACE INTO users (id, email, doc) VALUES (?, ?, ?)').bind(
          user.id,
          user.email.toLowerCase(),
          JSON.stringify(user),
        ),
      )
    }
    for (const product of payload.products) {
      statements.push(
        this.db.prepare('INSERT OR REPLACE INTO products (id, doc) VALUES (?, ?)').bind(product.id, JSON.stringify(product)),
      )
    }
    for (const payment of payload.payments) {
      statements.push(
        this.db
          .prepare('INSERT OR REPLACE INTO payments (id, transaction_id, doc) VALUES (?, ?, ?)')
          .bind(payment.id, payment.transactionId, JSON.stringify(payment)),
      )
    }
    for (const permission of payload.permissions) {
      const id = `perm_${permission.role}_${permission.permission.replace('.', '_')}`
      const doc = JSON.stringify({ id, ...permission })
      statements.push(
        this.db
          .prepare('INSERT OR REPLACE INTO permissions (id, role, permission, allowed, doc) VALUES (?, ?, ?, ?, ?)')
          .bind(id, permission.role, permission.permission, permission.allowed ? 1 : 0, doc),
      )
    }
    for (const report of payload.reports) {
      statements.push(
        this.db.prepare('INSERT OR REPLACE INTO reports (id, doc) VALUES (?, ?)').bind(report.id, JSON.stringify(report)),
      )
    }
    for (const workflow of payload.workflows) {
      statements.push(
        this.db
          .prepare('INSERT OR REPLACE INTO workflows (id, doc) VALUES (?, ?)')
          .bind(workflow.id, JSON.stringify(workflow)),
      )
    }
    for (const entry of payload.audit) {
      statements.push(
        this.db.prepare('INSERT OR REPLACE INTO audit (id, doc) VALUES (?, ?)').bind(entry.id, JSON.stringify(entry)),
      )
    }

    const CHUNK = 40
    for (let index = 0; index < statements.length; index += CHUNK) {
      await this.db.batch(statements.slice(index, index + CHUNK))
    }
  }

  private async listDocs(table: string, direction: 'ASC' | 'DESC'): Promise<DocRow[]> {
    await this.ensure()
    const { results } = await this.db.prepare(`SELECT doc FROM ${table} ORDER BY rowid ${direction}`).all<DocRow>()
    return results
  }

  private async findDoc(table: string, id: string): Promise<DocRow | null> {
    await this.ensure()
    return this.db.prepare(`SELECT doc FROM ${table} WHERE id = ?`).bind(id).first<DocRow>()
  }

  private async put(table: string, id: string, doc: string, extra: Record<string, unknown> = {}): Promise<void> {
    await this.ensure()
    const columns = ['id', ...Object.keys(extra)]
    const values = [id, ...Object.values(extra)]
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}, doc) VALUES (${columns.map(() => '?').join(', ')}, ?)`,
      )
      .bind(...values, doc)
      .run()
  }

  private async patch<T>(table: string, id: string, patchBody: CollectionPatch<T>, extra?: (next: T) => Record<string, unknown>): Promise<T | null> {
    await this.ensure()
    const row = await this.findDoc(table, id)
    if (!row) return null
    const existing = JSON.parse(row.doc) as T
    const next = { ...existing, ...patchBody, id } as T & { id: string }
    const columns = extra ? ['doc', ...Object.keys(extra(next))] : ['doc']
    const values = extra ? [JSON.stringify(next), ...Object.values(extra(next))] : [JSON.stringify(next)]
    await this.db
      .prepare(`UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ?`)
      .bind(...values, id)
      .run()
    return next
  }

  private async countRows(table: string): Promise<number> {
    await this.ensure()
    const row = await this.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{ count: number }>()
    return Number(row?.count ?? 0)
  }

  users = {
    findByEmail: async (email: string) => {
      await this.ensure()
      const row = await this.db
        .prepare('SELECT doc FROM users WHERE email = ?')
        .bind(email.toLowerCase())
        .first<DocRow>()
      return parse<UserRecord>(row ?? null)
    },
    findById: async (id: string) => parse<UserRecord>(await this.findDoc('users', id)),
    create: async (user: UserRecord) => {
      await this.put('users', user.id, JSON.stringify(user), { email: user.email.toLowerCase() })
      return user
    },
    list: async () => parseAll<UserRecord>(await this.listDocs('users', 'ASC')),
  }

  products = {
    list: async () => parseAll<Product>(await this.listDocs('products', 'ASC')),
    findById: async (id: string) => parse<Product>(await this.findDoc('products', id)),
    findByIds: async (ids: string[]) => {
      if (!ids.length) return []
      await this.ensure()
      const placeholders = ids.map(() => '?').join(', ')
      const { results } = await this.db
        .prepare(`SELECT doc FROM products WHERE id IN (${placeholders}) ORDER BY rowid ASC`)
        .bind(...ids)
        .all<DocRow>()
      return parseAll<Product>(results)
    },
    create: async (product: Product) => {
      await this.put('products', product.id, JSON.stringify(product))
      return product
    },
    update: async (id: string, patchBody: CollectionPatch<Product>) => this.patch<Product>('products', id, patchBody),
    remove: async (id: string) => {
      await this.ensure()
      const result = await this.db.prepare('DELETE FROM products WHERE id = ?').bind(id).run()
      return (result.meta?.changes ?? 0) > 0
    },
  }

  payments = {
    list: async () => parseAll<Payment>(await this.listDocs('payments', 'ASC')),
    findById: async (id: string) => parse<Payment>(await this.findDoc('payments', id)),
    findByTransactionId: async (transactionId: string) => {
      await this.ensure()
      const row = await this.db
        .prepare('SELECT doc FROM payments WHERE transaction_id = ?')
        .bind(transactionId)
        .first<DocRow>()
      return parse<Payment>(row ?? null)
    },
    create: async (payment: Payment) => {
      await this.put('payments', payment.id, JSON.stringify(payment), { transaction_id: payment.transactionId })
      return payment
    },
    removeAll: async () => {
      await this.ensure()
      const before = await this.countRows('payments')
      await this.db.prepare('DELETE FROM payments').run()
      return before
    },
  }

  reports = {
    list: async () => parseAll<Report>(await this.listDocs('reports', 'DESC')),
    findById: async (id: string) => parse<Report>(await this.findDoc('reports', id)),
    create: async (report: Report) => {
      await this.put('reports', report.id, JSON.stringify(report))
      return report
    },
    update: async (id: string, patchBody: CollectionPatch<Report>) => this.patch<Report>('reports', id, patchBody),
  }

  workflows = {
    list: async () => parseAll<Workflow>(await this.listDocs('workflows', 'DESC')),
    findById: async (id: string) => parse<Workflow>(await this.findDoc('workflows', id)),
    create: async (workflow: Workflow) => {
      await this.put('workflows', workflow.id, JSON.stringify(workflow))
      return workflow
    },
    update: async (id: string, patchBody: CollectionPatch<Workflow>) =>
      this.patch<Workflow>('workflows', id, patchBody),
  }

  audit = {
    list: async () => parseAll<AuditEntry>(await this.listDocs('audit', 'DESC')),
    create: async (entry: AuditEntry) => {
      await this.put('audit', entry.id, JSON.stringify(entry))
      return entry
    },
  }

  permissions = {
    list: async () => parseAll<PermissionRecord>(await this.listDocs('permissions', 'ASC')),
    find: async (role: Role, permission: PermissionRecord['permission']) => {
      await this.ensure()
      const row = await this.db
        .prepare('SELECT doc FROM permissions WHERE role = ? AND permission = ?')
        .bind(role, permission)
        .first<DocRow>()
      return parse<PermissionRecord>(row ?? null)
    },
    upsert: async (role: Role, permission: PermissionRecord['permission'], allowed: boolean) => {
      const existing = await this.permissions.find(role, permission)
      if (existing) {
        const next: PermissionRecord = { ...existing, allowed }
        await this.put('permissions', next.id, JSON.stringify(next), {
          role,
          permission,
          allowed: allowed ? 1 : 0,
        })
        return next
      }
      const record: PermissionRecord = {
        id: `perm_${role}_${permission.replace('.', '_')}_${crypto.randomUUID().slice(0, 4)}`,
        role,
        permission,
        allowed,
      }
      await this.put('permissions', record.id, JSON.stringify(record), {
        role,
        permission,
        allowed: allowed ? 1 : 0,
      })
      return record
    },
  }

  async counts() {
    return {
      users: await this.countRows('users'),
      products: await this.countRows('products'),
      payments: await this.countRows('payments'),
      workflows: await this.countRows('workflows'),
    }
  }
}
