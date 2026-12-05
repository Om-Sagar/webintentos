import mongoose, { Schema } from 'mongoose'

import { env } from '../env'
import type { AuditEntry, Payment, PermissionRecord, Product, Report, Role, Workflow } from '../../shared/types'
import type { CollectionPatch, Repo, UserRecord } from './types'

type Raw = Record<string, unknown>

function toPlain<T>(doc: unknown): T {
  const record = doc as Raw
  delete record._id
  delete record.__v
  return record as unknown as T
}

function model(name: string, schema: Schema): mongoose.Model<Raw> {
  return (mongoose.models[name] as mongoose.Model<Raw> | undefined) ?? mongoose.model<Raw>(name, schema)
}

const UserSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: String,
    email: { type: String, required: true, unique: true, index: true },
    role: String,
    passwordHash: String,
    createdAt: String,
  },
  { versionKey: false },
)

const ProductSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: String,
    brand: String,
    category: String,
    price: Number,
    ram: String,
    processor: String,
    storage: String,
    description: String,
    stockStatus: String,
    createdAt: String,
    updatedAt: String,
  },
  { versionKey: false },
)

const PaymentSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    transactionId: { type: String, required: true, unique: true, index: true },
    customerId: String,
    customerName: String,
    amount: Number,
    currency: String,
    method: String,
    status: { type: String, index: true },
    gatewayResponse: String,
    failureReason: String,
    createdAt: { type: String, index: true },
    productId: String,
    productName: String,
    assignedTo: String,
  },
  { versionKey: false },
)

const ReportSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    type: String,
    title: String,
    range: Object,
    generatedBy: Object,
    createdAt: String,
    workflowId: String,
    summary: Array,
    chart: Array,
    table: Object,
    exports: Array,
  },
  { versionKey: false, minimize: false },
)

const WorkflowSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    request: String,
    interpretation: Object,
    steps: Array,
    status: { type: String, index: true },
    createdBy: Object,
    createdAt: String,
    startedAt: String,
    finishedAt: String,
    durationMs: Number,
    verification: Object,
    result: Object,
    awaitingStepId: String,
    error: Object,
  },
  { versionKey: false, minimize: false },
)

const AuditSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    timestamp: { type: String, index: true },
    userId: String,
    userEmail: String,
    role: String,
    intent: String,
    actionId: String,
    actionLabel: String,
    workflowId: String,
    params: Object,
    permission: Object,
    result: String,
    message: String,
    verification: String,
    error: String,
  },
  { versionKey: false, minimize: false },
)

const PermissionSchema: Schema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    role: String,
    permission: String,
    allowed: Boolean,
  },
  { versionKey: false },
)

const UserModel = model('User', UserSchema)
const ProductModel = model('Product', ProductSchema)
const PaymentModel = model('Payment', PaymentSchema)
const ReportModel = model('Report', ReportSchema)
const WorkflowModel = model('Workflow', WorkflowSchema)
const AuditModel = model('AuditLog', AuditSchema)
const PermissionModel = model('Permission', PermissionSchema)

export class MongoRepo implements Repo {
  driver = 'mongodb' as const
  detail = 'MongoDB · connected'

  async init() {
    await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 4000 })
    const db = mongoose.connection.db
    this.detail = `MongoDB · ${db?.databaseName ?? 'connected'}`
  }

  async close() {
    await mongoose.disconnect()
  }

  users = {
    findByEmail: async (email: string) => {
      const doc = await UserModel.findOne({ email: email.toLowerCase() }).lean()
      return doc ? toPlain<UserRecord>(doc) : null
    },
    findById: async (id: string) => {
      const doc = await UserModel.findOne({ id }).lean()
      return doc ? toPlain<UserRecord>(doc) : null
    },
    create: async (user: UserRecord) => {
      await UserModel.create(user as unknown as Raw)
      return user
    },
    list: async () => (await UserModel.find({}).lean()).map((doc) => toPlain<UserRecord>(doc)),
  }

  products = {
    list: async () => (await ProductModel.find({}).lean()).map((doc) => toPlain<Product>(doc)),
    findById: async (id: string) => {
      const doc = await ProductModel.findOne({ id }).lean()
      return doc ? toPlain<Product>(doc) : null
    },
    findByIds: async (ids: string[]) =>
      (await ProductModel.find({ id: { $in: ids } }).lean()).map((doc) => toPlain<Product>(doc)),
    create: async (product: Product) => {
      await ProductModel.create(product as unknown as Raw)
      return product
    },
    update: async (id: string, patch: CollectionPatch<Product>) => {
      const doc = await ProductModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean()
      return doc ? toPlain<Product>(doc) : null
    },
    remove: async (id: string) => {
      const result = await ProductModel.deleteOne({ id })
      return result.deletedCount === 1
    },
  }

  payments = {
    list: async () => (await PaymentModel.find({}).lean()).map((doc) => toPlain<Payment>(doc)),
    findById: async (id: string) => {
      const doc = await PaymentModel.findOne({ id }).lean()
      return doc ? toPlain<Payment>(doc) : null
    },
    findByTransactionId: async (transactionId: string) => {
      const doc = await PaymentModel.findOne({ transactionId }).lean()
      return doc ? toPlain<Payment>(doc) : null
    },
    create: async (payment: Payment) => {
      await PaymentModel.create(payment as unknown as Raw)
      return payment
    },
    removeAll: async () => {
      const result = await PaymentModel.deleteMany({})
      return result.deletedCount ?? 0
    },
  }

  reports = {
    list: async () => (await ReportModel.find({}).lean()).map((doc) => toPlain<Report>(doc)),
    findById: async (id: string) => {
      const doc = await ReportModel.findOne({ id }).lean()
      return doc ? toPlain<Report>(doc) : null
    },
    create: async (report: Report) => {
      await ReportModel.create(report as unknown as Raw)
      return report
    },
    update: async (id: string, patch: CollectionPatch<Report>) => {
      const doc = await ReportModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean()
      return doc ? toPlain<Report>(doc) : null
    },
  }

  workflows = {
    list: async () => (await WorkflowModel.find({}).sort({ createdAt: -1 }).lean()).map((doc) => toPlain<Workflow>(doc)),
    findById: async (id: string) => {
      const doc = await WorkflowModel.findOne({ id }).lean()
      return doc ? toPlain<Workflow>(doc) : null
    },
    create: async (workflow: Workflow) => {
      await WorkflowModel.create(workflow as unknown as Raw)
      return workflow
    },
    update: async (id: string, patch: CollectionPatch<Workflow>) => {
      const doc = await WorkflowModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean()
      return doc ? toPlain<Workflow>(doc) : null
    },
  }

  audit = {
    list: async () => (await AuditModel.find({}).sort({ timestamp: -1 }).lean()).map((doc) => toPlain<AuditEntry>(doc)),
    create: async (entry: AuditEntry) => {
      await AuditModel.create(entry as unknown as Raw)
      return entry
    },
  }

  permissions = {
    list: async () =>
      (await PermissionModel.find({}).lean()).map((doc) => toPlain<PermissionRecord>(doc)),
    find: async (role: Role, permission: PermissionRecord['permission']) => {
      const doc = await PermissionModel.findOne({ role, permission }).lean()
      return doc ? toPlain<PermissionRecord>(doc) : null
    },
    upsert: async (role: Role, permission: PermissionRecord['permission'], allowed: boolean) => {
      const id = `perm_${role}_${permission.replace('.', '_')}`
      const doc = await PermissionModel.findOneAndUpdate(
        { role, permission },
        { $set: { allowed, id, role, permission } },
        { upsert: true, new: true },
      ).lean()
      return toPlain<PermissionRecord>(doc)
    },
  }

  async counts() {
    const [users, products, payments, workflows] = await Promise.all([
      UserModel.countDocuments(),
      ProductModel.countDocuments(),
      PaymentModel.countDocuments(),
      WorkflowModel.countDocuments(),
    ])
    return { users, products, payments, workflows }
  }
}
