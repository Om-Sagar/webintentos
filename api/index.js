// server/repo/file.ts
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
var EMPTY = {
  users: [],
  products: [],
  payments: [],
  reports: [],
  workflows: [],
  audit: [],
  permissions: []
};
var FileRepo = class {
  driver = "file";
  detail = "File store \xB7 server/.data/db.json";
  path;
  data = structuredClone(EMPTY);
  queue = Promise.resolve();
  constructor() {
    const override = process.env.FILE_STORE_DIR?.trim();
    const base2 = override ? resolve(override) : process.env.VERCEL ? resolve(tmpdir(), "webintentos") : resolve(process.cwd(), "server/.data");
    this.path = resolve(base2, "db.json");
  }
  async init() {
    try {
      const raw = await readFile(this.path, "utf8");
      this.data = { ...structuredClone(EMPTY), ...JSON.parse(raw) };
    } catch {
      this.data = structuredClone(EMPTY);
    }
    this.detail = `File store \xB7 ${this.path}`;
  }
  async close() {
    await this.queue;
  }
  persist() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.queue = this.queue.then(async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot, "utf8");
      await rename(tmp, this.path);
    });
    return this.queue;
  }
  async write(mutate) {
    const result = mutate(this.data);
    await this.persist();
    return result;
  }
  users = {
    findByEmail: async (email) => this.data.users.find((u) => u.email === email.toLowerCase()) ?? null,
    findById: async (id) => this.data.users.find((u) => u.id === id) ?? null,
    create: async (user) => this.write((db) => {
      db.users.push(user);
      return user;
    }),
    list: async () => this.data.users
  };
  products = {
    list: async () => this.data.products,
    findById: async (id) => this.data.products.find((p) => p.id === id) ?? null,
    findByIds: async (ids) => this.data.products.filter((p) => ids.includes(p.id)),
    create: async (product) => this.write((db) => {
      db.products.push(product);
      return product;
    }),
    update: async (id, patch) => this.write((db) => {
      const index = db.products.findIndex((p) => p.id === id);
      if (index === -1) return null;
      const next = { ...db.products[index], ...patch, id };
      db.products[index] = next;
      return next;
    }),
    remove: async (id) => this.write((db) => {
      const before = db.products.length;
      db.products = db.products.filter((p) => p.id !== id);
      return db.products.length < before;
    })
  };
  payments = {
    list: async () => this.data.payments,
    findById: async (id) => this.data.payments.find((p) => p.id === id) ?? null,
    findByTransactionId: async (transactionId) => this.data.payments.find((p) => p.transactionId === transactionId) ?? null,
    create: async (payment2) => this.write((db) => {
      db.payments.push(payment2);
      return payment2;
    }),
    removeAll: async () => this.write((db) => {
      const count = db.payments.length;
      db.payments = [];
      return count;
    })
  };
  reports = {
    list: async () => this.data.reports,
    findById: async (id) => this.data.reports.find((r) => r.id === id) ?? null,
    create: async (report) => this.write((db) => {
      db.reports.unshift(report);
      return report;
    }),
    update: async (id, patch) => this.write((db) => {
      const index = db.reports.findIndex((r) => r.id === id);
      if (index === -1) return null;
      const next = { ...db.reports[index], ...patch, id };
      db.reports[index] = next;
      return next;
    })
  };
  workflows = {
    list: async () => [...this.data.workflows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    findById: async (id) => this.data.workflows.find((w) => w.id === id) ?? null,
    create: async (workflow) => this.write((db) => {
      db.workflows.unshift(workflow);
      return workflow;
    }),
    update: async (id, patch) => this.write((db) => {
      const index = db.workflows.findIndex((w) => w.id === id);
      if (index === -1) return null;
      const next = { ...db.workflows[index], ...patch, id };
      db.workflows[index] = next;
      return next;
    })
  };
  audit = {
    list: async () => [...this.data.audit].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    create: async (entry) => this.write((db) => {
      db.audit.unshift(entry);
      return entry;
    })
  };
  permissions = {
    list: async () => this.data.permissions,
    find: async (role, permission) => this.data.permissions.find((p) => p.role === role && p.permission === permission) ?? null,
    upsert: async (role, permission, allowed) => this.write((db) => {
      const existing = db.permissions.find((p) => p.role === role && p.permission === permission);
      if (existing) {
        existing.allowed = allowed;
        return existing;
      }
      const record = {
        id: `perm_${role}_${permission.replace(".", "_")}_${randomUUID().slice(0, 4)}`,
        role,
        permission,
        allowed
      };
      db.permissions.push(record);
      return record;
    })
  };
  async counts() {
    return {
      users: this.data.users.length,
      products: this.data.products.length,
      payments: this.data.payments.length,
      workflows: this.data.workflows.length
    };
  }
};

// server/repo/mongo.ts
import mongoose, { Schema } from "mongoose";

// server/env.ts
import "dotenv/config";

// server/ai-config.ts
var EMPTY2 = {
  configured: false,
  provider: "none",
  model: "deterministic parser",
  openaiKey: "",
  openaiBaseUrl: "https://api.openai.com/v1",
  openaiModel: "gpt-4o-mini",
  geminiKey: "",
  geminiModel: "gemini-2.5-flash"
};
var current = { ...EMPTY2 };
function configureAi(input) {
  const openaiKey = (input.openaiKey ?? "").trim();
  const geminiKey = (input.geminiKey ?? "").trim();
  const openaiBaseUrl = (input.openaiBaseUrl ?? EMPTY2.openaiBaseUrl).replace(/\/+$/, "");
  const openaiModel = (input.openaiModel ?? EMPTY2.openaiModel).trim() || EMPTY2.openaiModel;
  const geminiModel = (input.geminiModel ?? EMPTY2.geminiModel).trim() || EMPTY2.geminiModel;
  current = {
    configured: Boolean(geminiKey || openaiKey),
    provider: geminiKey ? "gemini" : openaiKey ? "openai" : "none",
    model: geminiKey ? geminiModel : openaiKey ? openaiModel : EMPTY2.model,
    openaiKey,
    openaiBaseUrl,
    openaiModel,
    geminiKey,
    geminiModel
  };
}
function getAiConfig() {
  return current;
}

// server/env.ts
function clean(value) {
  return (value ?? "").trim();
}
var env = {
  port: Number(process.env.API_PORT ?? 8788),
  mongoUri: clean(process.env.MONGODB_URI),
  openaiKey: clean(process.env.OPENAI_API_KEY),
  openaiBaseUrl: (clean(process.env.OPENAI_BASE_URL) || "https://api.openai.com/v1").replace(/\/+$/, ""),
  openaiModel: clean(process.env.OPENAI_MODEL) || "gpt-4o-mini",
  geminiKey: clean(process.env.GEMINI_API_KEY),
  geminiModel: clean(process.env.GEMINI_MODEL) || "gemini-2.5-flash"
};
configureAi({
  openaiKey: env.openaiKey,
  openaiBaseUrl: env.openaiBaseUrl,
  openaiModel: env.openaiModel,
  geminiKey: env.geminiKey,
  geminiModel: env.geminiModel
});
var aiProvider = env.geminiKey ? "gemini" : env.openaiKey ? "openai" : "none";
var aiModel = env.geminiKey ? env.geminiModel : env.openaiKey ? env.openaiModel : "deterministic parser";
var aiConfigured = Boolean(env.geminiKey || env.openaiKey);

// server/repo/mongo.ts
function toPlain(doc) {
  const record = doc;
  delete record._id;
  delete record.__v;
  return record;
}
function model(name, schema) {
  return mongoose.models[name] ?? mongoose.model(name, schema);
}
var UserSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: String,
    email: { type: String, required: true, unique: true, index: true },
    role: String,
    passwordHash: String,
    createdAt: String
  },
  { versionKey: false }
);
var ProductSchema = new Schema(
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
    updatedAt: String
  },
  { versionKey: false }
);
var PaymentSchema = new Schema(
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
    assignedTo: String
  },
  { versionKey: false }
);
var ReportSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    type: String,
    title: String,
    range: Object,
    createdAt: String,
    workflowId: String,
    summary: Array,
    chart: Array,
    table: Object,
    exports: Array
  },
  { versionKey: false, minimize: false }
);
var WorkflowSchema = new Schema(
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
    error: Object
  },
  { versionKey: false, minimize: false }
);
var AuditSchema = new Schema(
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
    error: String
  },
  { versionKey: false, minimize: false }
);
var PermissionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    role: String,
    permission: String,
    allowed: Boolean
  },
  { versionKey: false }
);
var UserModel = model("User", UserSchema);
var ProductModel = model("Product", ProductSchema);
var PaymentModel = model("Payment", PaymentSchema);
var ReportModel = model("Report", ReportSchema);
var WorkflowModel = model("Workflow", WorkflowSchema);
var AuditModel = model("AuditLog", AuditSchema);
var PermissionModel = model("Permission", PermissionSchema);
var MongoRepo = class {
  driver = "mongodb";
  detail = "MongoDB \xB7 connected";
  async init() {
    await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 4e3 });
    const db = mongoose.connection.db;
    this.detail = `MongoDB \xB7 ${db?.databaseName ?? "connected"}`;
  }
  async close() {
    await mongoose.disconnect();
  }
  users = {
    findByEmail: async (email) => {
      const doc = await UserModel.findOne({ email: email.toLowerCase() }).lean();
      return doc ? toPlain(doc) : null;
    },
    findById: async (id) => {
      const doc = await UserModel.findOne({ id }).lean();
      return doc ? toPlain(doc) : null;
    },
    create: async (user) => {
      await UserModel.create(user);
      return user;
    },
    list: async () => (await UserModel.find({}).lean()).map((doc) => toPlain(doc))
  };
  products = {
    list: async () => (await ProductModel.find({}).lean()).map((doc) => toPlain(doc)),
    findById: async (id) => {
      const doc = await ProductModel.findOne({ id }).lean();
      return doc ? toPlain(doc) : null;
    },
    findByIds: async (ids) => (await ProductModel.find({ id: { $in: ids } }).lean()).map((doc) => toPlain(doc)),
    create: async (product) => {
      await ProductModel.create(product);
      return product;
    },
    update: async (id, patch) => {
      const doc = await ProductModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean();
      return doc ? toPlain(doc) : null;
    },
    remove: async (id) => {
      const result = await ProductModel.deleteOne({ id });
      return result.deletedCount === 1;
    }
  };
  payments = {
    list: async () => (await PaymentModel.find({}).lean()).map((doc) => toPlain(doc)),
    findById: async (id) => {
      const doc = await PaymentModel.findOne({ id }).lean();
      return doc ? toPlain(doc) : null;
    },
    findByTransactionId: async (transactionId) => {
      const doc = await PaymentModel.findOne({ transactionId }).lean();
      return doc ? toPlain(doc) : null;
    },
    create: async (payment2) => {
      await PaymentModel.create(payment2);
      return payment2;
    },
    removeAll: async () => {
      const result = await PaymentModel.deleteMany({});
      return result.deletedCount ?? 0;
    }
  };
  reports = {
    list: async () => (await ReportModel.find({}).lean()).map((doc) => toPlain(doc)),
    findById: async (id) => {
      const doc = await ReportModel.findOne({ id }).lean();
      return doc ? toPlain(doc) : null;
    },
    create: async (report) => {
      await ReportModel.create(report);
      return report;
    },
    update: async (id, patch) => {
      const doc = await ReportModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean();
      return doc ? toPlain(doc) : null;
    }
  };
  workflows = {
    list: async () => (await WorkflowModel.find({}).sort({ createdAt: -1 }).lean()).map((doc) => toPlain(doc)),
    findById: async (id) => {
      const doc = await WorkflowModel.findOne({ id }).lean();
      return doc ? toPlain(doc) : null;
    },
    create: async (workflow) => {
      await WorkflowModel.create(workflow);
      return workflow;
    },
    update: async (id, patch) => {
      const doc = await WorkflowModel.findOneAndUpdate({ id }, { $set: patch }, { new: true }).lean();
      return doc ? toPlain(doc) : null;
    }
  };
  audit = {
    list: async () => (await AuditModel.find({}).sort({ timestamp: -1 }).lean()).map((doc) => toPlain(doc)),
    create: async (entry) => {
      await AuditModel.create(entry);
      return entry;
    }
  };
  permissions = {
    list: async () => (await PermissionModel.find({}).lean()).map((doc) => toPlain(doc)),
    find: async (role, permission) => {
      const doc = await PermissionModel.findOne({ role, permission }).lean();
      return doc ? toPlain(doc) : null;
    },
    upsert: async (role, permission, allowed) => {
      const id = `perm_${role}_${permission.replace(".", "_")}`;
      const doc = await PermissionModel.findOneAndUpdate(
        { role, permission },
        { $set: { allowed, id, role, permission } },
        { upsert: true, new: true }
      ).lean();
      return toPlain(doc);
    }
  };
  async counts() {
    const [users, products, payments, workflows] = await Promise.all([
      UserModel.countDocuments(),
      ProductModel.countDocuments(),
      PaymentModel.countDocuments(),
      WorkflowModel.countDocuments()
    ]);
    return { users, products, payments, workflows };
  }
};

// server/seed.ts
import bcrypt from "bcryptjs";

// server/reports/compute.ts
function formatMoney(value) {
  return `\u20B9${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}
function formatDate(iso2, long = false) {
  const date = /* @__PURE__ */ new Date(`${iso2.slice(0, 10)}T00:00:00.000Z`);
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
    timeZone: "UTC"
  });
}
function formatRange(start, end) {
  return `${formatDate(start)} \u2013 ${formatDate(end)}`;
}
function dayKey(iso2) {
  return iso2.slice(0, 10);
}
function inRange(iso2, start, end) {
  const day = dayKey(iso2);
  return day >= start && day <= end;
}
function daysBetween(start, end) {
  const days = [];
  const cursor = /* @__PURE__ */ new Date(`${start}T00:00:00.000Z`);
  const last = /* @__PURE__ */ new Date(`${end}T00:00:00.000Z`);
  while (cursor <= last && days.length < 62) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}
function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}
function paidInRange(payments, start, end) {
  return payments.filter((p) => p.status === "paid" && inRange(p.createdAt, start, end));
}
function productSales(payments) {
  const map = /* @__PURE__ */ new Map();
  for (const payment2 of payments) {
    const key = payment2.productId ?? payment2.transactionId;
    const name = payment2.productName ?? "Unlinked payment";
    const row = map.get(key) ?? { id: payment2.productId, name, units: 0, revenue: 0 };
    row.units += 1;
    row.revenue += payment2.amount;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue);
}
function computeSalesReport(payments, products, start, end) {
  const paid = paidInRange(payments, start, end);
  const failed = payments.filter((p) => p.status === "failed" && inRange(p.createdAt, start, end));
  const refunded = payments.filter((p) => p.status === "refunded" && inRange(p.createdAt, start, end));
  const revenue = paid.reduce((sum, p) => sum + p.amount, 0);
  const refundedValue = refunded.reduce((sum, p) => sum + p.amount, 0);
  const days = daysBetween(start, end);
  const chart = days.map((day) => ({
    label: formatDate(day),
    value: paid.filter((p) => dayKey(p.createdAt) === day).reduce((sum, p) => sum + p.amount, 0)
  }));
  const sales = productSales(paid);
  const totalUnits = sales.reduce((sum, s) => sum + s.units, 0);
  const catalog = new Map(products.map((p) => [p.id, p]));
  const table = {
    columns: ["Product", "Units sold", "Revenue", "Share", "Stock"],
    rows: sales.map((s) => [
      s.name,
      s.units,
      formatMoney(s.revenue),
      revenue ? `${Math.round(s.revenue / revenue * 100)}%` : "0%",
      (s.id ? catalog.get(s.id)?.stockStatus : void 0)?.replaceAll("_", " ") ?? "unlinked"
    ])
  };
  return {
    title: `Sales report \xB7 ${formatRange(start, end)}`,
    summary: [
      { label: "Net revenue", value: formatMoney(revenue - refundedValue) },
      { label: "Paid transactions", value: String(paid.length) },
      { label: "Average payment", value: formatMoney(paid.length ? revenue / paid.length : 0) },
      { label: "Failed attempts", value: String(failed.length) },
      { label: "Refunds", value: formatMoney(refundedValue) },
      { label: "Units sold", value: String(totalUnits) }
    ],
    chart,
    table
  };
}
function computePaymentReport(payments, start, end) {
  const range = payments.filter((p) => inRange(p.createdAt, start, end));
  const paid = range.filter((p) => p.status === "paid");
  const failed = range.filter((p) => p.status === "failed");
  const pending = range.filter((p) => p.status === "pending");
  const refunded = range.filter((p) => p.status === "refunded");
  const collected = paid.reduce((sum, p) => sum + p.amount, 0);
  const failedValue = failed.reduce((sum, p) => sum + p.amount, 0);
  const failureRate = range.length ? failed.length / range.length * 100 : 0;
  const days = daysBetween(start, end);
  const chart = days.map((day) => ({
    label: formatDate(day),
    value: range.filter((p) => dayKey(p.createdAt) === day).length
  }));
  const table = {
    columns: ["Transaction", "Customer", "Amount", "Reason", "Date"],
    rows: failed.map((p) => [
      p.transactionId,
      p.customerName,
      formatMoney(p.amount),
      p.failureReason ?? "No failure reason recorded",
      formatDate(p.createdAt)
    ])
  };
  return {
    title: `Payment report \xB7 ${formatRange(start, end)}`,
    summary: [
      { label: "Collected", value: formatMoney(collected) },
      { label: "Transactions", value: String(range.length) },
      { label: "Failed", value: `${failed.length} \xB7 ${formatMoney(failedValue)}` },
      { label: "Failure rate", value: `${failureRate.toFixed(1)}%` },
      { label: "Pending", value: String(pending.length) },
      { label: "Refunded", value: String(refunded.length) }
    ],
    chart,
    table
  };
}
function computeProductReport(payments, products, start, end) {
  const paid = paidInRange(payments, start, end);
  const sales = productSales(paid);
  const revenue = sales.reduce((sum, s) => sum + s.revenue, 0);
  const top = sales[0];
  const catalog = new Map(products.map((p) => [p.id, p]));
  const best = sales[0];
  const bestProduct = best?.id ? catalog.get(best.id) : void 0;
  const chart = sales.slice(0, 8).map((s) => ({ label: s.name, value: s.revenue }));
  const table = {
    columns: ["Product", "Units", "Revenue", "List price", "Stock"],
    rows: sales.map((s) => {
      const product = s.id ? catalog.get(s.id) : void 0;
      return [
        s.name,
        s.units,
        formatMoney(s.revenue),
        product ? formatMoney(product.price) : "\u2014",
        product ? product.stockStatus.replaceAll("_", " ") : "unlinked"
      ];
    })
  };
  return {
    title: `Product performance \xB7 ${formatRange(start, end)}`,
    summary: [
      { label: "Revenue attributed", value: formatMoney(revenue) },
      { label: "Products sold", value: String(sales.length) },
      { label: "Units sold", value: String(sales.reduce((sum, s) => sum + s.units, 0)) },
      { label: "Top performer", value: top ? top.name : "No sales in range" },
      { label: "Top performer stock", value: bestProduct ? bestProduct.stockStatus.replaceAll("_", " ") : "n/a" }
    ],
    chart,
    table
  };
}
function generateId(prefix) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}
function reportToCsv(report) {
  const escape = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const lines = [];
  lines.push(escape(report.title));
  lines.push(escape(`Range: ${report.range.start} to ${report.range.end}`));
  lines.push(escape(`Generated at ${report.createdAt}`));
  lines.push("");
  lines.push(["Metric", "Value"].map(escape).join(","));
  for (const row of report.summary) lines.push([row.label, row.value].map(escape).join(","));
  lines.push("");
  lines.push(report.table.columns.map(escape).join(","));
  for (const row of report.table.rows) lines.push(row.map(escape).join(","));
  return `${lines.join("\n")}
`;
}

// shared/permissions.ts
var PERMISSIONS = [
  {
    key: "products.read",
    label: "View products",
    group: "Products",
    description: "Browse, search and compare catalog records.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "products.write",
    label: "Manage products",
    group: "Products",
    description: "Create products and change price or stock.",
    defaults: { admin: true, manager: true, employee: false }
  },
  {
    key: "products.delete",
    label: "Delete products",
    group: "Products",
    description: "Permanently remove a product from the catalog.",
    defaults: { admin: true, manager: false, employee: false }
  },
  {
    key: "payments.read",
    label: "View payments",
    group: "Payments",
    description: "List and inspect transactions. Employees only see assigned payments.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "payments.write",
    label: "Record payments",
    group: "Payments",
    description: "Add a transaction or import one from a CSV file.",
    defaults: { admin: true, manager: true, employee: false }
  },
  {
    key: "payments.investigate",
    label: "Investigate failures",
    group: "Payments",
    description: "Open the failure record of a declined transaction.",
    defaults: { admin: true, manager: true, employee: false }
  },
  {
    key: "payments.delete",
    label: "Delete payments",
    group: "Payments",
    description: "Destructive: erase transaction records. Requires confirmation.",
    defaults: { admin: true, manager: false, employee: false }
  },
  {
    key: "reports.read",
    label: "View reports",
    group: "Reports",
    description: "Open generated reports and their figures.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "reports.generate",
    label: "Generate reports",
    group: "Reports",
    description: "Aggregate real records into a sales, payment or product report.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "reports.export",
    label: "Export reports",
    group: "Reports",
    description: "Download a report as CSV or PDF.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "workflows.read",
    label: "View workflow history",
    group: "Platform",
    description: "Read execution history. Employees only see their own workflows.",
    defaults: { admin: true, manager: true, employee: true }
  },
  {
    key: "audit.read",
    label: "Read audit logs",
    group: "Platform",
    description: "Inspect the append-only audit trail.",
    defaults: { admin: true, manager: false, employee: false }
  },
  {
    key: "permissions.manage",
    label: "Manage permissions",
    group: "Platform",
    description: "Change the role permission matrix.",
    defaults: { admin: true, manager: false, employee: false }
  }
];
var PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);
function defaultPermission(role, key) {
  return PERMISSIONS.find((p) => p.key === key)?.defaults[role] ?? false;
}
var DEMO_PASSWORDS = {
  admin: "Admin@2026",
  manager: "Manager@2026",
  employee: "Employee@2026"
};

// server/seed-data.ts
var T = (iso2) => `${iso2}.000Z`;
var SEED_USERS = [
  {
    id: "usr_admin",
    name: "Riya Malhotra",
    email: "admin@webintentos.demo",
    role: "admin",
    password: DEMO_PASSWORDS.admin,
    createdAt: "2026-08-02T09:00:00.000Z"
  },
  {
    id: "usr_manager",
    name: "Karan Shah",
    email: "manager@webintentos.demo",
    role: "manager",
    password: DEMO_PASSWORDS.manager,
    createdAt: "2026-08-02T09:05:00.000Z"
  },
  {
    id: "usr_employee",
    name: "Dev Singh",
    email: "employee@webintentos.demo",
    role: "employee",
    password: DEMO_PASSWORDS.employee,
    createdAt: "2026-08-02T09:10:00.000Z"
  }
];
var SEED_PRODUCTS = [
  {
    id: "prd_acer_aspire3",
    name: "Acer Aspire 3",
    brand: "Acer",
    category: "Everyday",
    price: 42990,
    ram: "8GB DDR4",
    processor: "AMD Ryzen 5 7520U",
    storage: "512GB SSD",
    description: "A dependable 15-inch laptop for everyday work and study.",
    stockStatus: "in_stock",
    createdAt: "2026-02-04T06:20:00.000Z",
    updatedAt: "2026-10-12T05:10:00.000Z"
  },
  {
    id: "prd_hp_15s",
    name: "HP 15s",
    brand: "HP",
    category: "Everyday",
    price: 46990,
    ram: "8GB DDR4",
    processor: "Intel Core i3-1215U",
    storage: "512GB SSD",
    description: "Thin everyday laptop with a full-size keyboard and long battery life.",
    stockStatus: "in_stock",
    createdAt: "2026-02-04T06:24:00.000Z",
    updatedAt: "2026-09-28T08:00:00.000Z"
  },
  {
    id: "prd_acer_swift",
    name: "Acer Swift Go 14",
    brand: "Acer",
    category: "Ultrabook",
    price: 64990,
    ram: "16GB LPDDR5",
    processor: "Intel Core i5-13500H",
    storage: "512GB SSD",
    description: "Lightweight OLED ultrabook with a 14-inch 2.8K display.",
    stockStatus: "in_stock",
    createdAt: "2026-03-11T10:15:00.000Z",
    updatedAt: "2026-10-02T11:30:00.000Z"
  },
  {
    id: "prd_lenovo_loq",
    name: "Lenovo LOQ 15",
    brand: "Lenovo",
    category: "Gaming",
    price: 79990,
    ram: "16GB DDR5",
    processor: "Intel Core i5-12450HX",
    storage: "512GB SSD",
    description: "Entry gaming laptop with a 144Hz panel and RTX 3050 graphics.",
    stockStatus: "low_stock",
    createdAt: "2026-03-15T07:45:00.000Z",
    updatedAt: "2026-11-06T09:05:00.000Z"
  },
  {
    id: "prd_msi_prestige",
    name: "MSI Prestige 14 Evo",
    brand: "MSI",
    category: "Business",
    price: 89990,
    ram: "16GB LPDDR5",
    processor: "Intel Core i7-13700H",
    storage: "1TB SSD",
    description: "Business ultrabook with a magnesium alloy chassis and Thunderbolt 4.",
    stockStatus: "in_stock",
    createdAt: "2026-04-01T05:30:00.000Z",
    updatedAt: "2026-10-19T05:30:00.000Z"
  },
  {
    id: "prd_asus_zenbook",
    name: "Asus Zenbook 14 OLED",
    brand: "Asus",
    category: "Ultrabook",
    price: 99990,
    ram: "16GB LPDDR5",
    processor: "Intel Core Ultra 5 125H",
    storage: "512GB SSD",
    description: "OLED ultrabook with an Intel Core Ultra processor and all-day battery.",
    stockStatus: "in_stock",
    createdAt: "2026-04-09T11:00:00.000Z",
    updatedAt: "2026-11-01T04:20:00.000Z"
  },
  {
    id: "prd_apple_air",
    name: "Apple MacBook Air M3",
    brand: "Apple",
    category: "Ultrabook",
    price: 114900,
    ram: "16GB Unified",
    processor: "Apple M3",
    storage: "512GB SSD",
    description: "Fanless 13-inch MacBook Air with the M3 chip and 18-hour battery.",
    stockStatus: "in_stock",
    createdAt: "2026-01-18T04:00:00.000Z",
    updatedAt: "2026-10-25T06:10:00.000Z"
  },
  {
    id: "prd_surface7",
    name: "Microsoft Surface Laptop 7",
    brand: "Microsoft",
    category: "Ultrabook",
    price: 119990,
    ram: "16GB LPDDR5x",
    processor: "Snapdragon X Elite",
    storage: "512GB SSD",
    description: "Copilot+ PC with a 13.8-inch touch display and all-day battery.",
    stockStatus: "low_stock",
    createdAt: "2026-05-20T08:40:00.000Z",
    updatedAt: "2026-11-14T07:45:00.000Z"
  },
  {
    id: "prd_dell_xps14",
    name: "Dell XPS 14",
    brand: "Dell",
    category: "Ultrabook",
    price: 142e3,
    ram: "16GB LPDDR5",
    processor: "Intel Core Ultra 7 155H",
    storage: "1TB SSD",
    description: "Machined aluminium ultrabook with a 14.5-inch InfinityEdge display.",
    stockStatus: "in_stock",
    createdAt: "2026-02-22T09:20:00.000Z",
    updatedAt: "2026-11-18T08:15:00.000Z"
  },
  {
    id: "prd_hp_spectre",
    name: "HP Spectre x360 14",
    brand: "HP",
    category: "Convertible",
    price: 154990,
    ram: "16GB LPDDR5",
    processor: "Intel Core Ultra 7 155H",
    storage: "1TB SSD",
    description: "2-in-1 convertible with a 2.8K OLED touchscreen and included stylus.",
    stockStatus: "in_stock",
    createdAt: "2026-03-02T10:00:00.000Z",
    updatedAt: "2026-10-30T12:00:00.000Z"
  },
  {
    id: "prd_thinkpad_x1",
    name: "Lenovo ThinkPad X1 Carbon Gen 12",
    brand: "Lenovo",
    category: "Business",
    price: 168e3,
    ram: "32GB LPDDR5",
    processor: "Intel Core Ultra 7 165U",
    storage: "1TB SSD",
    description: "Carbon-fibre business flagship with a 14-inch 3K display and MIL-STD durability.",
    stockStatus: "low_stock",
    createdAt: "2026-01-30T06:00:00.000Z",
    updatedAt: "2026-11-20T10:10:00.000Z"
  },
  {
    id: "prd_razer_blade",
    name: "Razer Blade 14",
    brand: "Razer",
    category: "Gaming",
    price: 249990,
    ram: "32GB DDR5",
    processor: "AMD Ryzen 9 8945HS",
    storage: "1TB SSD",
    description: "14-inch gaming laptop with an RTX 4070 and a 240Hz QHD+ display.",
    stockStatus: "out_of_stock",
    createdAt: "2026-04-14T13:30:00.000Z",
    updatedAt: "2026-11-24T09:40:00.000Z"
  }
];
var productName = (id) => SEED_PRODUCTS.find((p) => p.id === id)?.name ?? null;
var productPrice = (id) => SEED_PRODUCTS.find((p) => p.id === id)?.price ?? 0;
function payment(n, customerId, customerName, productId, method, status, createdAt, failureReason = null, assignedTo = null) {
  const gatewayResponse = status === "failed" ? JSON.stringify({
    status: "failed",
    code: failureReason?.match(/code (\d+)/)?.[1] ?? "05",
    message: failureReason?.replace(/\s*\(gateway code \d+\)/, "") ?? "Payment declined"
  }) : status === "refunded" ? JSON.stringify({ status: "refunded", code: "0", message: "Refund processed to source" }) : status === "pending" ? JSON.stringify({ status: "pending", code: "AWAITED", message: "Awaiting customer confirmation" }) : JSON.stringify({ status: "captured", code: "0", message: "Payment captured" });
  return {
    id: `pay_${n}`,
    transactionId: `TXN${n}`,
    customerId,
    customerName,
    amount: productPrice(productId),
    currency: "INR",
    method,
    status,
    gatewayResponse,
    failureReason,
    createdAt,
    productId,
    productName: productName(productId),
    assignedTo
  };
}
var SEED_PAYMENTS = [
  payment(1001, "cust_aarav", "Aarav Mehta", "prd_dell_xps14", "card", "paid", "2026-10-04T10:24:00.000Z"),
  payment(1002, "cust_priya", "Priya Sharma", "prd_apple_air", "upi", "paid", "2026-10-07T14:05:00.000Z"),
  payment(1003, "cust_rohan", "Rohan Iyer", "prd_lenovo_loq", "netbanking", "pending", "2026-10-09T09:12:00.000Z"),
  payment(1004, "cust_sneha", "Sneha Patel", "prd_acer_swift", "card", "paid", "2026-10-12T16:40:00.000Z"),
  payment(
    1005,
    "cust_vikram",
    "Vikram Rao",
    "prd_thinkpad_x1",
    "card",
    "failed",
    "2026-10-15T11:03:00.000Z",
    "3-D Secure authentication not completed (gateway code 14)"
  ),
  payment(1006, "cust_ananya", "Ananya Nair", "prd_surface7", "upi", "paid", "2026-10-18T08:55:00.000Z"),
  payment(1007, "cust_kabir", "Kabir Singh", "prd_hp_spectre", "card", "refunded", "2026-10-22T12:20:00.000Z"),
  payment(1008, "cust_meera", "Meera Joshi", "prd_razer_blade", "netbanking", "paid", "2026-10-27T15:35:00.000Z"),
  payment(1009, "cust_arjun", "Arjun Reddy", "prd_hp_15s", "wallet", "paid", "2026-11-01T09:05:00.000Z"),
  payment(1010, "cust_divya", "Divya Menon", "prd_msi_prestige", "upi", "paid", "2026-11-02T13:15:00.000Z", null, "usr_employee"),
  payment(1011, "cust_ishaan", "Ishaan Gupta", "prd_dell_xps14", "card", "paid", "2026-11-03T10:48:00.000Z"),
  payment(1012, "cust_nisha", "Nisha Verma", "prd_acer_aspire3", "card", "paid", "2026-11-04T18:02:00.000Z"),
  payment(1013, "cust_aarav", "Aarav Mehta", "prd_asus_zenbook", "upi", "pending", "2026-11-05T07:30:00.000Z"),
  payment(1014, "cust_priya", "Priya Sharma", "prd_thinkpad_x1", "netbanking", "paid", "2026-11-06T12:12:00.000Z"),
  payment(
    1015,
    "cust_rohan",
    "Rohan Iyer",
    "prd_hp_spectre",
    "card",
    "failed",
    "2026-11-08T19:44:00.000Z",
    "Card expired (gateway code 33)"
  ),
  payment(1016, "cust_sneha", "Sneha Patel", "prd_razer_blade", "card", "paid", "2026-11-09T08:10:00.000Z"),
  payment(1017, "cust_vikram", "Vikram Rao", "prd_acer_aspire3", "upi", "refunded", "2026-11-10T11:25:00.000Z"),
  payment(1018, "cust_ananya", "Ananya Nair", "prd_hp_15s", "wallet", "paid", "2026-11-11T16:50:00.000Z"),
  payment(1019, "cust_kabir", "Kabir Singh", "prd_asus_zenbook", "upi", "paid", "2026-11-12T09:38:00.000Z"),
  payment(1020, "cust_meera", "Meera Joshi", "prd_apple_air", "card", "paid", "2026-11-13T14:03:00.000Z"),
  payment(
    1021,
    "cust_arjun",
    "Arjun Reddy",
    "prd_lenovo_loq",
    "netbanking",
    "failed",
    "2026-11-14T10:17:00.000Z",
    "Bank host unreachable (gateway code 91)"
  ),
  payment(1022, "cust_divya", "Divya Menon", "prd_surface7", "card", "paid", "2026-11-16T08:26:00.000Z"),
  payment(1023, "cust_ishaan", "Ishaan Gupta", "prd_msi_prestige", "card", "paid", "2026-11-18T17:41:00.000Z"),
  payment(
    1024,
    "cust_nisha",
    "Nisha Verma",
    "prd_dell_xps14",
    "card",
    "failed",
    "2026-11-20T13:52:00.000Z",
    "Issuer declined: insufficient funds (gateway code 51)",
    "usr_employee"
  ),
  payment(1025, "cust_aarav", "Aarav Mehta", "prd_razer_blade", "netbanking", "paid", "2026-11-22T10:30:00.000Z"),
  payment(1026, "cust_priya", "Priya Sharma", "prd_acer_swift", "netbanking", "pending", "2026-11-25T15:08:00.000Z"),
  payment(1027, "cust_rohan", "Rohan Iyer", "prd_thinkpad_x1", "card", "paid", "2026-11-27T11:19:00.000Z"),
  payment(1028, "cust_sneha", "Sneha Patel", "prd_apple_air", "upi", "paid", "2026-11-28T10:44:00.000Z", null, "usr_employee"),
  payment(1029, "cust_vikram", "Vikram Rao", "prd_surface7", "card", "paid", "2026-11-30T09:58:00.000Z"),
  payment(1030, "cust_ananya", "Ananya Nair", "prd_hp_spectre", "card", "paid", "2026-12-01T12:36:00.000Z"),
  payment(
    1031,
    "cust_kabir",
    "Kabir Singh",
    "prd_acer_swift",
    "upi",
    "failed",
    "2026-12-02T08:14:00.000Z",
    "UPI collect request expired (gateway code 72)"
  )
];
var SEED_PERMISSIONS = PERMISSIONS.flatMap(
  (definition) => Object.keys(definition.defaults).map((role) => ({
    id: `perm_${role}_${definition.key.replace(".", "_")}`,
    role,
    permission: definition.key,
    allowed: definition.defaults[role]
  }))
);
function verification(status, expected, actual, detail, checkedAt) {
  return { status, expected, actual, detail, checkedAt };
}
function step(id, label, description, kind, status, opts = {}) {
  return {
    id,
    label,
    description,
    kind,
    actionId: null,
    dependsOn: [],
    status,
    permission: null,
    destructive: false,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    inputSummary: null,
    outputSummary: null,
    error: null,
    verification: null,
    result: null,
    ...opts
  };
}
var granted = verification(
  "passed",
  "All required permissions are granted to the role",
  "3 of 3 granted",
  "Checked against the permission matrix on the server.",
  T("2026-11-30T09:30:01")
);
var SEED_WORKFLOWS = [
  {
    id: "wf_seed_sales_nov",
    request: "Generate a sales report for November",
    interpretation: {
      intent: "generate_sales_report",
      entity: "reports",
      operation: "aggregate_and_generate",
      filters: { dateRange: { start: "2026-11-01", end: "2026-11-30" } },
      requiredActions: ["fetch_payments", "fetch_products", "generate_sales_report"],
      requiresClarification: false,
      clarificationQuestion: null,
      destructive: false,
      source: "llm",
      confidence: 0.94,
      explanation: "November 2026 sales report generated from paid transactions."
    },
    status: "completed",
    createdBy: { id: "usr_manager", name: "Karan Shah", email: "manager@webintentos.demo", role: "manager" },
    createdAt: T("2026-11-30T09:30:01"),
    startedAt: T("2026-11-30T09:30:01"),
    finishedAt: T("2026-11-30T09:30:02"),
    durationMs: 1480,
    verification: verification(
      "passed",
      "Report persisted with totals matching the aggregated payments",
      "Report rpt_seed_sales_nov exists with 21 paid transactions",
      "Re-read the report after writing it and compared the revenue total.",
      T("2026-11-30T09:30:02")
    ),
    result: {
      summary: "Generated the November sales report from paid transactions and verified its totals.",
      table: null,
      comparison: null,
      products: null,
      payments: null,
      report: null,
      export: null,
      deleted: null,
      analysis: null
    },
    awaitingStepId: null,
    error: null,
    steps: [
      step("permission", "Validate permissions", "The backend checks every required permission for the authenticated user.", "permission", "completed", {
        startedAt: T("2026-11-30T09:30:01"),
        finishedAt: T("2026-11-30T09:30:01"),
        durationMs: 24,
        outputSummary: "3 permissions granted",
        verification: granted
      }),
      step("fetch_payments", "Fetch payments", "Read November transactions from the payments collection.", "action", "completed", {
        actionId: "fetch_payments",
        dependsOn: ["permission"],
        permission: "payments.read",
        startedAt: T("2026-11-30T09:30:01"),
        finishedAt: T("2026-11-30T09:30:01"),
        durationMs: 86,
        outputSummary: "Fetched 23 payments for 1\u201330 Nov 2026",
        verification: verification("passed", "Every payment falls inside the range", "23 of 23 match", "Dates re-checked after the read.", T("2026-11-30T09:30:01"))
      }),
      step("fetch_products", "Fetch products", "Read the catalog for product attribution.", "action", "completed", {
        actionId: "fetch_products",
        dependsOn: ["permission"],
        permission: "products.read",
        startedAt: T("2026-11-30T09:30:01"),
        finishedAt: T("2026-11-30T09:30:01"),
        durationMs: 41,
        outputSummary: "Fetched 12 products",
        verification: verification("passed", "Catalog contains 12 products", "12 products read", "Count matched the store.", T("2026-11-30T09:30:01"))
      }),
      step("generate_sales_report", "Generate sales report", "Aggregate paid payments and write the report record.", "action", "completed", {
        actionId: "generate_sales_report",
        dependsOn: ["fetch_payments", "fetch_products"],
        permission: "reports.generate",
        startedAt: T("2026-11-30T09:30:01"),
        finishedAt: T("2026-11-30T09:30:02"),
        durationMs: 212,
        outputSummary: "Saved report rpt_seed_sales_nov",
        verification: verification("passed", "Report exists and revenue matches", "rpt_seed_sales_nov verified", "Re-read the saved report.", T("2026-11-30T09:30:02"))
      }),
      step("verify", "Verify final state", "Confirm the workflow produced the expected persisted state.", "verify", "completed", {
        dependsOn: ["generate_sales_report"],
        startedAt: T("2026-11-30T09:30:02"),
        finishedAt: T("2026-11-30T09:30:02"),
        durationMs: 31,
        outputSummary: "Report and totals verified",
        verification: verification("passed", "Report and totals exist", "Verified", "Independent read after execution.", T("2026-11-30T09:30:02"))
      }),
      step("audit", "Save execution history", "Append the execution summary to the audit trail.", "audit", "completed", {
        dependsOn: ["verify"],
        startedAt: T("2026-11-30T09:30:02"),
        finishedAt: T("2026-11-30T09:30:02"),
        durationMs: 12,
        outputSummary: "Audit entry recorded",
        verification: verification("passed", "Audit entry is readable", "Audit entry recorded", "Read the append-only entry back.", T("2026-11-30T09:30:02"))
      })
    ]
  },
  {
    id: "wf_seed_failed_fetch",
    request: "Find all failed payments from November",
    interpretation: {
      intent: "investigate_failed_payments",
      entity: "payments",
      operation: "filter",
      filters: { status: "failed", dateRange: { start: "2026-11-01", end: "2026-11-30" } },
      requiredActions: ["fetch_payments", "filter_payments"],
      requiresClarification: false,
      clarificationQuestion: null,
      destructive: false,
      source: "deterministic",
      confidence: 0.88,
      explanation: "Filtered November payments to failed transactions."
    },
    status: "failed",
    createdBy: { id: "usr_employee", name: "Dev Singh", email: "employee@webintentos.demo", role: "employee" },
    createdAt: T("2026-11-28T14:05:12"),
    startedAt: T("2026-11-28T14:05:12"),
    finishedAt: T("2026-11-28T14:05:14"),
    durationMs: 2010,
    verification: verification("failed", "Filtered list persisted", "Upstream read timed out", "The fetch step failed, so nothing was verified.", T("2026-11-28T14:05:14")),
    result: null,
    awaitingStepId: null,
    error: {
      code: "UPSTREAM_TIMEOUT",
      message: "The payments collection did not respond in time. The read was retried once and failed.",
      retryable: true
    },
    steps: [
      step("permission", "Validate permissions", "The backend checks every required permission for the authenticated user.", "permission", "completed", {
        startedAt: T("2026-11-28T14:05:12"),
        finishedAt: T("2026-11-28T14:05:12"),
        durationMs: 19,
        outputSummary: "2 permissions granted"
      }),
      step("fetch_payments", "Fetch payments", "Read November transactions from the payments collection.", "action", "completed", {
        actionId: "fetch_payments",
        dependsOn: ["permission"],
        permission: "payments.read",
        startedAt: T("2026-11-28T14:05:12"),
        finishedAt: T("2026-11-28T14:05:12"),
        durationMs: 140,
        outputSummary: "Fetched 23 payments for 1\u201330 Nov 2026"
      }),
      step("filter_payments", "Filter failed payments", "Keep only transactions with status failed.", "action", "failed", {
        actionId: "filter_payments",
        dependsOn: ["fetch_payments"],
        permission: "payments.read",
        startedAt: T("2026-11-28T14:05:13"),
        finishedAt: T("2026-11-28T14:05:14"),
        durationMs: 1400,
        error: {
          code: "UPSTREAM_TIMEOUT",
          message: "The payments collection did not respond in time. The read was retried once and failed.",
          retryable: true
        }
      }),
      step("verify", "Verify final state", "Confirm the workflow produced the expected persisted state.", "verify", "skipped", {
        dependsOn: ["filter_payments"]
      }),
      step("audit", "Save execution history", "Append the execution summary to the audit trail.", "audit", "skipped", {
        dependsOn: ["verify"]
      })
    ]
  },
  {
    id: "wf_seed_denied_delete",
    request: "Delete all payment records",
    interpretation: {
      intent: "delete_payments",
      entity: "payments",
      operation: "delete",
      filters: { all: true },
      requiredActions: ["delete_payments"],
      requiresClarification: false,
      clarificationQuestion: null,
      destructive: true,
      source: "deterministic",
      confidence: 0.9,
      explanation: "Requested deletion of every payment record."
    },
    status: "blocked",
    createdBy: { id: "usr_employee", name: "Dev Singh", email: "employee@webintentos.demo", role: "employee" },
    createdAt: T("2026-11-26T11:20:04"),
    startedAt: T("2026-11-26T11:20:04"),
    finishedAt: T("2026-11-26T11:20:04"),
    durationMs: 61,
    verification: verification("not_run", "Payments remain intact", "No write attempted", "Permission validation stopped execution.", T("2026-11-26T11:20:04")),
    result: null,
    awaitingStepId: null,
    error: {
      code: "PERMISSION_DENIED",
      message: "payments.delete is not granted to the employee role, so the workflow was blocked.",
      retryable: false
    },
    steps: [
      step("permission", "Validate permissions", "The backend checks every required permission for the authenticated user.", "permission", "failed", {
        startedAt: T("2026-11-26T11:20:04"),
        finishedAt: T("2026-11-26T11:20:04"),
        durationMs: 9,
        error: {
          code: "PERMISSION_DENIED",
          message: "payments.delete is not granted to the employee role.",
          retryable: false
        },
        verification: verification("failed", "payments.delete granted", "Missing for employee", "Denied by the server permission matrix.", T("2026-11-26T11:20:04"))
      }),
      step("delete_payments", "Delete payment records", "Remove every transaction record from the database.", "action", "skipped", {
        actionId: "delete_payments",
        dependsOn: ["permission"],
        permission: "payments.delete",
        destructive: true
      }),
      step("verify", "Verify final state", "Confirm the workflow produced the expected persisted state.", "verify", "skipped", {
        dependsOn: ["delete_payments"]
      }),
      step("audit", "Save execution history", "Append the execution summary to the audit trail.", "audit", "skipped", {
        dependsOn: ["verify"]
      })
    ]
  }
];
function audit(id, timestamp, user, intent, actionId, actionLabel, workflowId, result, message, opts = {}) {
  return {
    id,
    timestamp,
    userId: user.id,
    userEmail: user.email,
    role: user.role,
    intent,
    actionId,
    actionLabel,
    workflowId,
    params: {},
    permission: null,
    result,
    message,
    verification: result === "success" ? "passed" : "not_run",
    error: null,
    ...opts
  };
}
var manager = { id: "usr_manager", email: "manager@webintentos.demo", role: "manager" };
var employee = { id: "usr_employee", email: "employee@webintentos.demo", role: "employee" };
var SEED_AUDIT = [
  audit("aud_seed_1", T("2026-11-30T09:30:02"), manager, "Generate a sales report for November", "generate_sales_report", "Generate sales report", "wf_seed_sales_nov", "success", "Generated the November sales report and verified its totals.", {
    params: { from: "2026-11-01", to: "2026-11-30" },
    permission: { key: "reports.generate", granted: true },
    verification: "passed"
  }),
  audit("aud_seed_2", T("2026-11-30T09:30:02"), manager, "Generate a sales report for November", "audit", "Save execution history", "wf_seed_sales_nov", "success", "Execution summary appended to the audit trail.", {
    permission: { key: null, granted: true },
    verification: "passed"
  }),
  audit("aud_seed_3", T("2026-11-28T14:05:14"), employee, "Find all failed payments from November", "filter_payments", "Filter failed payments", "wf_seed_failed_fetch", "failure", "Payments read timed out. The step can be retried safely.", {
    permission: { key: "payments.read", granted: true },
    verification: "failed",
    error: "UPSTREAM_TIMEOUT: The payments collection did not respond in time."
  }),
  audit("aud_seed_4", T("2026-11-26T11:20:04"), employee, "Delete all payment records", "delete_payments", "Delete payment records", "wf_seed_denied_delete", "denied", "Blocked: payments.delete is not granted to the employee role.", {
    permission: { key: "payments.delete", granted: false },
    verification: "failed",
    error: "PERMISSION_DENIED"
  }),
  audit("aud_seed_5", T("2026-11-24T17:12:51"), manager, "Find why transaction TXN1024 failed", "investigate_payment_failure", "Investigate payment failure", null, "success", "Explained TXN1024 from its stored failure reason.", {
    params: { transactionId: "TXN1024" },
    permission: { key: "payments.investigate", granted: true },
    verification: "passed"
  }),
  audit("aud_seed_6", T("2026-11-21T10:02:33"), employee, "Show products below \u20B950,000", "filter_products", "Filter products", null, "success", "Returned 2 products under \u20B950,000.", {
    params: { maxPrice: 5e4 },
    permission: { key: "products.read", granted: true },
    verification: "passed"
  }),
  audit("aud_seed_7", T("2026-11-19T08:45:19"), manager, "Generate a payment report for October", "generate_payment_report", "Generate payment report", null, "success", "Generated the October payment report.", {
    params: { from: "2026-10-01", to: "2026-10-31" },
    permission: { key: "reports.generate", granted: true },
    verification: "passed"
  })
];

// server/seed.ts
var defaultHash = (plain) => bcrypt.hash(plain, 10);
async function buildSeedPayload(options = {}) {
  const hash = options.hashPassword ?? defaultHash;
  const users = [];
  for (const user of SEED_USERS) {
    users.push({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      passwordHash: await hash(user.password),
      createdAt: user.createdAt
    });
  }
  const reports = [
    buildReport(
      "rpt_seed_sales_nov",
      "sales",
      computeSalesReport(SEED_PAYMENTS, SEED_PRODUCTS, "2026-11-01", "2026-11-30"),
      "2026-11-01",
      "2026-11-30",
      "2026-11-30T09:30:02.000Z",
      "wf_seed_sales_nov"
    ),
    buildReport(
      "rpt_seed_payments_oct",
      "payments",
      computePaymentReport(SEED_PAYMENTS, "2026-10-01", "2026-10-31"),
      "2026-10-01",
      "2026-10-31",
      "2026-11-01T10:14:22.000Z",
      null
    )
  ];
  return {
    users,
    products: [...SEED_PRODUCTS],
    payments: [...SEED_PAYMENTS],
    permissions: SEED_PERMISSIONS.map((permission) => ({
      role: permission.role,
      permission: permission.permission,
      allowed: permission.allowed
    })),
    reports,
    workflows: [...SEED_WORKFLOWS],
    audit: [...SEED_AUDIT]
  };
}
async function seedRepo(repo2, options = {}) {
  const counts = await repo2.counts();
  if (counts.users > 0) return;
  const payload = await buildSeedPayload(options);
  for (const user of payload.users) await repo2.users.create(user);
  for (const product of payload.products) await repo2.products.create(product);
  for (const payment2 of payload.payments) await repo2.payments.create(payment2);
  for (const permission of payload.permissions) {
    await repo2.permissions.upsert(permission.role, permission.permission, permission.allowed);
  }
  for (const report of payload.reports) await repo2.reports.create(report);
  for (const workflow of payload.workflows) await repo2.workflows.create(workflow);
  for (const entry of payload.audit) await repo2.audit.create(entry);
}
function buildReport(id, type, computed, start, end, createdAt, workflowId) {
  return {
    id,
    type,
    title: computed.title,
    range: { start, end },
    createdAt,
    workflowId,
    summary: computed.summary,
    chart: computed.chart,
    table: computed.table,
    exports: []
  };
}

// server/repo/index.ts
async function openRepo() {
  if (env.mongoUri) {
    const repo3 = new MongoRepo();
    try {
      await repo3.init();
      console.log("[db] connected to MongoDB");
      await seedRepo(repo3);
      return repo3;
    } catch (error) {
      console.warn(
        `[db] MongoDB unavailable (${error.message}). Falling back to the file store.`
      );
      await repo3.close().catch(() => void 0);
    }
  } else {
    console.warn("[db] MONGODB_URI is not set. Using the file store at server/.data/db.json.");
  }
  const repo2 = new FileRepo();
  await repo2.init();
  await seedRepo(repo2);
  return repo2;
}

// src/worker/api.ts
import { Hono } from "hono";

// server/errors.ts
var ApiError = class extends Error {
  status;
  code;
  retryable;
  details;
  constructor(status, code, message, options) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.details = options?.details;
  }
};
var badRequest = (message, details) => new ApiError(400, "INVALID_REQUEST", message, { details });
var forbidden = (message = "You do not have permission to perform this action.") => new ApiError(403, "FORBIDDEN", message);
var notFound = (message = "That record was not found.") => new ApiError(404, "NOT_FOUND", message);
var conflict = (message) => new ApiError(409, "CONFLICT", message);

// server/reports/pdf.ts
var PAGE_WIDTH = 595.28;
var PAGE_HEIGHT = 841.89;
var MARGIN = 44;
var CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
var BOTTOM = 72;
var INK = "0.11 0.10 0.09";
var MUTED = "0.46 0.43 0.39";
var FAINT = "0.62 0.59 0.55";
var ACCENT = "0.93 0.63 0.35";
var ACCENT_DEEP = "0.60 0.36 0.16";
var SURFACE = "0.97 0.96 0.94";
var LINE = "0.87 0.85 0.82";
var WHITE = "1 1 1";
var BODY = "F1";
var BOLD = "F2";
function normalize(value) {
  return value.replaceAll("\u20B9", "Rs ").replaceAll("\u2013", "-").replaceAll("\u2014", "-").replaceAll("\xB7", "-").replaceAll("\u2019", "'").replaceAll("\u201C", '"').replaceAll("\u201D", '"').replace(/[^\x20-\x7e]/g, "?");
}
function escapePdf(value) {
  return normalize(value).replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}
function num(value) {
  return (Math.round(value * 100) / 100).toString();
}
function measure(text, size, font = BODY) {
  return normalize(text).length * size * (font === BOLD ? 0.55 : 0.5);
}
function truncate(text, width, size, font = BODY) {
  const value = normalize(text);
  if (measure(value, size, font) <= width) return value;
  let out = value;
  while (out.length > 1 && measure(`${out}..`, size, font) > width) out = out.slice(0, -1);
  return `${out}..`;
}
function wrap(text, width, size, font) {
  const words = normalize(text).split(" ");
  const lines = [];
  let current2 = "";
  for (const word of words) {
    const candidate = current2 ? `${current2} ${word}` : word;
    if (measure(candidate, size, font) <= width || !current2) {
      current2 = candidate;
    } else {
      lines.push(current2);
      current2 = word;
    }
  }
  if (current2) lines.push(current2);
  return lines.length ? lines : [""];
}
var rectOp = (x, y, w, h, color) => `${color} rg
${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`;
var lineOp = (x1, y1, x2, y2, color, width = 0.7) => `${color} RG
${num(width)} w
${num(x1)} ${num(y1)} m
${num(x2)} ${num(y2)} l S`;
function textOp(x, y, size, color, value, font = BODY, tracking = 0) {
  const spacing = tracking ? ` ${num(tracking)} Tc` : "";
  return `${color} rg
BT
/${font} ${num(size)} Tf${spacing}
1 0 0 1 ${num(x)} ${num(y)} Tm
(${escapePdf(value)}) Tj
ET`;
}
function reportToPdf(report) {
  const pages = [];
  let ops = [];
  let y = 0;
  const push = (...commands) => {
    ops.push(...commands.filter(Boolean));
  };
  const drawCover = () => {
    push(
      rectOp(0, PAGE_HEIGHT - 132, PAGE_WIDTH, 132, INK),
      rectOp(0, PAGE_HEIGHT - 138, PAGE_WIDTH, 6, ACCENT),
      textOp(MARGIN, PAGE_HEIGHT - 42, 7.5, ACCENT, "WEBINTENTOS", BOLD, 1.8),
      textOp(MARGIN, PAGE_HEIGHT - 58, 7, "0.70 0.67 0.63", "REPORT", BOLD, 1.4)
    );
    const titleLines = wrap(report.title, CONTENT_WIDTH - 20, 19, BOLD).slice(0, 2);
    titleLines.forEach((line, index) => {
      push(textOp(MARGIN, PAGE_HEIGHT - 88 - index * 24, 19, WHITE, line, BOLD));
    });
    const badge = report.type.toUpperCase();
    const badgeWidth = measure(badge, 7, BOLD) + 22;
    push(
      rectOp(PAGE_WIDTH - MARGIN - badgeWidth, PAGE_HEIGHT - 46, badgeWidth, 18, "0.24 0.22 0.20"),
      textOp(PAGE_WIDTH - MARGIN - badgeWidth + 11, PAGE_HEIGHT - 40, 7, ACCENT, badge, BOLD, 1.1)
    );
    y = PAGE_HEIGHT - 168;
    push(
      textOp(MARGIN, y + 14, 6.2, MUTED, "REPORTING RANGE", BOLD, 1.2),
      textOp(MARGIN, y, 10.5, INK, `${formatDate(report.range.start)}  -  ${formatDate(report.range.end)}`),
      textOp(MARGIN + CONTENT_WIDTH / 2, y + 14, 6.2, MUTED, "GENERATED", BOLD, 1.2),
      textOp(MARGIN + CONTENT_WIDTH / 2, y, 10.5, INK, formatDate(report.createdAt)),
      lineOp(MARGIN, y - 16, PAGE_WIDTH - MARGIN, y - 16, LINE)
    );
    y -= 42;
  };
  const drawContinuation = () => {
    push(
      rectOp(0, PAGE_HEIGHT - 54, PAGE_WIDTH, 54, INK),
      rectOp(0, PAGE_HEIGHT - 58, PAGE_WIDTH, 4, ACCENT),
      textOp(MARGIN, PAGE_HEIGHT - 33, 8.5, WHITE, truncate(report.title, CONTENT_WIDTH - 130, 8.5, BOLD), BOLD),
      textOp(PAGE_WIDTH - MARGIN - 62, PAGE_HEIGHT - 33, 6.5, FAINT, "WEBINTENTOS", BOLD, 1.2)
    );
    y = PAGE_HEIGHT - 88;
  };
  const newPage = () => {
    if (ops.length) pages.push(ops);
    ops = [];
    if (pages.length === 0) drawCover();
    else drawContinuation();
  };
  const ensure = (needed) => {
    if (y - needed < BOTTOM) newPage();
  };
  const section = (title) => {
    ensure(60);
    push(
      textOp(MARGIN, y, 7.2, ACCENT_DEEP, title.toUpperCase(), BOLD, 1.6),
      lineOp(MARGIN, y - 8, PAGE_WIDTH - MARGIN, y - 8, ACCENT, 1)
    );
    y -= 26;
  };
  const summaryCards = (rows) => {
    const columns = 3;
    const gap = 10;
    const cardWidth = (CONTENT_WIDTH - gap * (columns - 1)) / columns;
    const cardHeight = 44;
    rows.forEach((row, index) => {
      const column = index % columns;
      if (column === 0) ensure(cardHeight + 10);
      const x = MARGIN + column * (cardWidth + gap);
      const top = y;
      push(
        rectOp(x, top - cardHeight, cardWidth, cardHeight, SURFACE),
        rectOp(x, top - cardHeight, 3, cardHeight, ACCENT),
        textOp(x + 12, top - 15, 6, MUTED, truncate(row.label, cardWidth - 22, 6, BOLD).toUpperCase(), BOLD, 0.6),
        textOp(x + 12, top - 32, 10, INK, truncate(row.value, cardWidth - 22, 10, BOLD), BOLD)
      );
      if (column === columns - 1 || index === rows.length - 1) y -= cardHeight + 10;
    });
    y -= 6;
  };
  const chartBars = (points) => {
    const items = points.slice(0, 16);
    if (!items.length) return;
    const areaHeight = 96;
    ensure(areaHeight + 46);
    const baseline = y - areaHeight;
    const max = Math.max(...items.map((item) => item.value), 1);
    const slot = CONTENT_WIDTH / items.length;
    const barWidth = Math.min(28, slot * 0.6);
    for (let step2 = 0; step2 <= 3; step2 += 1) {
      const gridY = baseline + areaHeight / 3 * step2;
      push(lineOp(MARGIN, gridY, PAGE_WIDTH - MARGIN, gridY, "0.93 0.92 0.90", 0.5));
    }
    items.forEach((item, index) => {
      const height = Math.max(2, Math.max(item.value, 0) / max * (areaHeight - 6));
      const x = MARGIN + slot * index + (slot - barWidth) / 2;
      push(
        rectOp(x, baseline, barWidth, height, ACCENT),
        rectOp(x, baseline, barWidth, Math.min(height, 3), ACCENT_DEEP),
        textOp(x + Math.max(0, (barWidth - measure(truncate(item.label, slot - 4, 5.6), 5.6)) / 2), baseline - 12, 5.6, MUTED, truncate(item.label, slot - 4, 5.6))
      );
    });
    y = baseline - 26;
  };
  const dataTable = (columns, rows) => {
    if (!rows.length || !columns.length) return;
    const weights = columns.map((column, index) => {
      const longest = rows.reduce(
        (max, row) => Math.max(max, String(row[index] ?? "").length),
        column.length
      );
      return Math.min(Math.max(longest, 8), 48);
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const widths = weights.map((weight) => weight / total * CONTENT_WIDTH);
    const headerHeight = 20;
    const rowHeight = 17;
    const drawHeader = () => {
      ensure(headerHeight + rowHeight * 2);
      push(rectOp(MARGIN, y - headerHeight, CONTENT_WIDTH, headerHeight, INK));
      let x = MARGIN;
      columns.forEach((column, index) => {
        push(
          textOp(
            x + 6,
            y - 13,
            6.4,
            WHITE,
            truncate(column, widths[index] - 12, 6.4, BOLD).toUpperCase(),
            BOLD,
            0.5
          )
        );
        x += widths[index];
      });
      y -= headerHeight;
    };
    drawHeader();
    rows.forEach((row, rowIndex) => {
      if (y - rowHeight < BOTTOM) {
        newPage();
        drawHeader();
      }
      if (rowIndex % 2 === 1) push(rectOp(MARGIN, y - rowHeight, CONTENT_WIDTH, rowHeight, SURFACE));
      let x = MARGIN;
      row.forEach((cell, index) => {
        push(textOp(x + 6, y - 11.5, 7.2, INK, truncate(String(cell), widths[index] - 12, 7.2)));
        x += widths[index];
      });
      push(lineOp(MARGIN, y - rowHeight, PAGE_WIDTH - MARGIN, y - rowHeight, LINE, 0.4));
      y -= rowHeight;
    });
    y -= 16;
  };
  newPage();
  if (report.summary.length) {
    section("Summary");
    summaryCards(report.summary);
  }
  if (report.chart.length) {
    section(report.type === "payments" ? "Activity" : "Revenue trend");
    chartBars(report.chart);
  }
  if (report.table.rows.length) {
    section("Detail");
    dataTable(report.table.columns, report.table.rows);
  } else {
    section("Detail");
    push(textOp(MARGIN, y - 12, 8.5, MUTED, "No rows were produced for this range with the current records."));
    y -= 30;
  }
  ensure(40);
  push(
    lineOp(MARGIN, y - 4, PAGE_WIDTH - MARGIN, y - 4, LINE),
    textOp(MARGIN, y - 20, 6.5, FAINT, `REPORT ID  ${report.id}`, BOLD, 0.9),
    textOp(MARGIN, y - 32, 6.5, FAINT, `SOURCE  ${report.type.toUpperCase()} REPORT  -  figures aggregated from stored records`)
  );
  pages.push(ops);
  const footer = (pageNumber) => {
    const label = truncate(report.title, CONTENT_WIDTH - 110, 6.5);
    return [
      lineOp(MARGIN, 52, PAGE_WIDTH - MARGIN, 52, LINE, 0.5),
      textOp(MARGIN, 38, 6.5, FAINT, `WebIntentOS  -  ${label}`),
      textOp(PAGE_WIDTH - MARGIN - 68, 38, 6.5, FAINT, `PAGE ${pageNumber} OF ${pages.length}`, BOLD, 0.8)
    ].join("\n");
  };
  const pageContents = pages.map((pageOps, index) => `${pageOps.join("\n")}
${footer(index + 1)}`);
  const pageCount = pageContents.length;
  const fontRegularId = 3 + pageCount * 2;
  const fontBoldId = fontRegularId + 1;
  const objects = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageContents.map((_, index) => `${3 + index} 0 R`).join(" ")}] /Count ${pageCount} >>`;
  pageContents.forEach((content, index) => {
    const pageId = 3 + index;
    const contentId = 3 + pageCount + index;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_WIDTH)} ${num(PAGE_HEIGHT)}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${content.length} >>
stream
${content}
endstream`;
  });
  objects[fontRegularId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[fontBoldId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj
${objects[id]}
endobj
`;
  }
  const xrefOffset = pdf.length;
  const size = objects.length;
  pdf += `xref
0 ${size}
0000000000 65535 f 
`;
  for (let id = 1; id < size; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n 
`;
  }
  pdf += `trailer
<< /Size ${size} /Root 1 0 R >>
startxref
${xrefOffset}
%%EOF
`;
  const bytes = new Uint8Array(pdf.length);
  for (let index = 0; index < pdf.length; index += 1) bytes[index] = pdf.charCodeAt(index) & 255;
  return bytes;
}

// server/engine/actions.ts
var str = (value) => typeof value === "string" ? value.trim() : "";
var optionalNumber = (value) => {
  const parsed = typeof value === "string" ? Number(value.replaceAll(",", "")) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
function output(summary, data, expected, actual, passed, detail, extra = {}) {
  return {
    summary,
    data,
    table: null,
    comparison: null,
    products: null,
    payments: null,
    report: null,
    export: null,
    deleted: null,
    analysis: null,
    ...extra,
    verification: { expected, actual, passed, detail }
  };
}
var PAYMENT_STATUSES = ["paid", "failed", "pending", "refunded"];
var STOCK_STATUSES = ["in_stock", "low_stock", "out_of_stock"];
function paymentMatches(payment2, status, search) {
  if (status && payment2.status !== status) return false;
  if (!search) return true;
  const haystack = [
    payment2.transactionId,
    payment2.customerId,
    payment2.customerName,
    payment2.method,
    payment2.gatewayResponse,
    payment2.failureReason ?? "",
    payment2.productName ?? ""
  ].join(" ").toLowerCase();
  return haystack.includes(search.toLowerCase());
}
function paymentTable(payments) {
  return {
    columns: ["Transaction", "Customer", "Amount", "Method", "Status", "Date"],
    rows: payments.map((payment2) => [
      payment2.transactionId,
      payment2.customerName,
      formatMoney(payment2.amount),
      payment2.method,
      payment2.status,
      formatDate(payment2.createdAt)
    ])
  };
}
function scopedPayments(repo2, user) {
  return repo2.payments.list().then(
    (payments) => user.role === "employee" ? payments.filter((payment2) => payment2.assignedTo === user.id) : payments
  );
}
function applyProductFilters(products, params) {
  const search = str(params.search).toLowerCase();
  const category = str(params.category).toLowerCase();
  const brand = str(params.brand).toLowerCase();
  const maxPrice = optionalNumber(params.maxPrice);
  const minPrice = optionalNumber(params.minPrice);
  const sort = str(params.sort);
  const filtered = products.filter((product) => {
    if (category && product.category.toLowerCase() !== category) return false;
    if (brand && product.brand.toLowerCase() !== brand) return false;
    if (maxPrice !== null && product.price > maxPrice) return false;
    if (minPrice !== null && product.price < minPrice) return false;
    if (search) {
      const haystack = [product.name, product.brand, product.category, product.processor, product.description].join(" ").toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
  if (sort === "price_asc") filtered.sort((a, b) => a.price - b.price);
  else if (sort === "price_desc") filtered.sort((a, b) => b.price - a.price);
  else if (sort === "name") filtered.sort((a, b) => a.name.localeCompare(b.name));
  else filtered.sort((a, b) => b.price - a.price);
  return filtered;
}
function productTable(products) {
  return {
    columns: ["Product", "Brand", "Price", "RAM", "Processor", "Stock"],
    rows: products.map((product) => [
      product.name,
      product.brand,
      formatMoney(product.price),
      product.ram,
      product.processor,
      product.stockStatus.replaceAll("_", " ")
    ])
  };
}
function productFiltersLabel(params) {
  const bits = [];
  if (str(params.search)) bits.push(`matching \u201C${str(params.search)}\u201D`);
  if (str(params.category)) bits.push(`in ${str(params.category)}`);
  if (str(params.brand)) bits.push(`from ${str(params.brand)}`);
  const maxPrice = optionalNumber(params.maxPrice);
  const minPrice = optionalNumber(params.minPrice);
  if (maxPrice !== null) bits.push(`under ${formatMoney(maxPrice)}`);
  if (minPrice !== null) bits.push(`above ${formatMoney(minPrice)}`);
  if (!bits.length) bits.push("across the catalog");
  return bits.join(" ");
}
function memoryGb(ram) {
  const match = ram.match(/(\d+)\s*GB/i);
  return match ? Number(match[1]) : 0;
}
function storageGb(storage) {
  const match = storage.match(/(\d+)\s*(TB|GB)/i);
  if (!match) return 0;
  return Number(match[1]) * (match[2].toUpperCase() === "TB" ? 1024 : 1);
}
function rangeLabel(from, to) {
  if (!from && !to) return "all dates";
  if (!from) return `until ${formatDate(to)}`;
  if (!to) return `from ${formatDate(from)}`;
  return `${formatDate(from)} \u2013 ${formatDate(to)}`;
}
function requireValidRange(params) {
  const from = str(params.from);
  const to = str(params.to);
  if (from && !isValidDate(from)) throw badRequest(`\u201C${from}\u201D is not a valid start date.`);
  if (to && !isValidDate(to)) throw badRequest(`\u201C${to}\u201D is not a valid end date.`);
  if (from && to && from > to) throw badRequest("The start date must be on or before the end date.");
  return { from, to };
}
async function buildReport2(context, type, title, summary, chart, table, from, to) {
  const report = {
    id: generateId("rpt"),
    type,
    title,
    range: { start: from, end: to },
    createdAt: (/* @__PURE__ */ new Date()).toISOString(),
    workflowId: context.workflowId,
    summary,
    chart,
    table,
    exports: []
  };
  return context.repo.reports.create(report);
}
var ACTIONS = [
  {
    id: "fetch_products",
    label: "Fetch products",
    description: "Read the product catalog from the database.",
    permission: "products.read",
    destructive: false,
    execute: async ({ repo: repo2 }) => {
      const products = await repo2.products.list();
      const again = await repo2.products.list();
      return output(
        `Fetched ${products.length} products.`,
        products,
        `${products.length} catalog records readable`,
        `${again.length} records re-read`,
        products.length === again.length,
        "Catalog re-counted after the read.",
        { products }
      );
    }
  },
  {
    id: "fetch_payments",
    label: "Fetch payments",
    description: "Read matching transactions from the payments collection.",
    permission: "payments.read",
    destructive: false,
    execute: async ({ repo: repo2, user, params }) => {
      const { from, to } = requireValidRange(params);
      const payments = (await scopedPayments(repo2, user)).filter((payment2) => {
        if (from && dayKey(payment2.createdAt) < from) return false;
        if (to && dayKey(payment2.createdAt) > to) return false;
        return true;
      });
      payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const valid = payments.every(
        (payment2) => (!from || dayKey(payment2.createdAt) >= from) && (!to || dayKey(payment2.createdAt) <= to)
      );
      const scopeNote = user.role === "employee" ? " assigned to you" : "";
      return output(
        `Fetched ${payments.length} payment${payments.length === 1 ? "" : "s"}${scopeNote} for ${rangeLabel(from, to)}.`,
        payments,
        `All ${payments.length} returned payments fall inside the range`,
        valid ? "Yes, verified against the raw timestamps" : "A record failed the range check",
        valid,
        "Every row was re-checked after the query.",
        { payments, table: paymentTable(payments) }
      );
    }
  },
  {
    id: "filter_payments",
    label: "Filter payments",
    description: "Apply status and free-text filters to fetched transactions.",
    permission: "payments.read",
    destructive: false,
    execute: async ({ params, deps }) => {
      const fetched = deps.fetch_payments;
      if (!fetched || !fetched.payments) throw badRequest("No fetched payments were available to filter.");
      const status = str(params.status);
      const search = str(params.search);
      if (status && !PAYMENT_STATUSES.includes(status)) {
        throw badRequest(`Unsupported payment status \u201C${status}\u201D.`);
      }
      const payments = fetched.payments.filter((payment2) => paymentMatches(payment2, status, search));
      const valid = payments.every((payment2) => paymentMatches(payment2, status, search));
      return output(
        `Filtered to ${payments.length} ${status || "matching"} transaction${payments.length === 1 ? "" : "s"}${search ? ` for \u201C${search}\u201D` : ""}.`,
        payments,
        `Every returned transaction matches ${status || "the search"}${search ? ` and \u201C${search}\u201D` : ""}`,
        valid ? `${payments.length} of ${fetched.payments.length} kept and checked` : "A mismatch was found",
        valid,
        "Each kept row was tested against the filter again.",
        { payments, table: paymentTable(payments) }
      );
    }
  },
  {
    id: "search_products",
    label: "Search products",
    description: "Search the catalog by name, brand, category or price.",
    permission: "products.read",
    destructive: false,
    execute: async ({ repo: repo2, params }) => {
      const products = applyProductFilters(await repo2.products.list(), params);
      const label = productFiltersLabel(params);
      return output(
        `Found ${products.length} product${products.length === 1 ? "" : "s"} ${label}.`,
        products,
        `Every product satisfies ${label}`,
        `${products.length} results checked`,
        products.every((product) => filterSingle(product, params)),
        "Re-tested each result against the requested filters.",
        { products, table: productTable(products) }
      );
    }
  },
  {
    id: "filter_products",
    label: "Filter products",
    description: "Filter the catalog by price, brand, category or stock.",
    permission: "products.read",
    destructive: false,
    execute: async ({ repo: repo2, params }) => {
      const products = applyProductFilters(await repo2.products.list(), params);
      const label = productFiltersLabel(params);
      return output(
        `Showing ${products.length} product${products.length === 1 ? "" : "s"} ${label}.`,
        products,
        `Every product satisfies ${label}`,
        `${products.length} results checked`,
        products.every((product) => filterSingle(product, params)),
        "Re-tested each result against the requested filters.",
        { products, table: productTable(products) }
      );
    }
  },
  {
    id: "compare_products",
    label: "Compare products",
    description: "Build a spec-for-spec comparison from real catalog records.",
    permission: "products.read",
    destructive: false,
    execute: async ({ repo: repo2, params }) => {
      const ids = Array.isArray(params.productIds) ? [...new Set(params.productIds.filter((id) => typeof id === "string"))] : [];
      if (ids.length < 2) throw badRequest("A comparison needs at least two products.");
      if (ids.length > 5) throw badRequest("Compare up to five products at a time.");
      const found = await repo2.products.findByIds(ids);
      const missing = ids.filter((id) => !found.some((product) => product.id === id));
      if (missing.length) throw notFound(`No catalog record exists for ${missing.join(", ")}.`);
      const products = ids.map((id) => found.find((product) => product.id === id)).filter(Boolean);
      const rows = [
        { label: "Price", values: products.map((product) => formatMoney(product.price)) },
        { label: "RAM", values: products.map((product) => product.ram) },
        { label: "Processor", values: products.map((product) => product.processor) },
        { label: "Storage", values: products.map((product) => product.storage) },
        { label: "Category", values: products.map((product) => product.category) },
        { label: "Stock", values: products.map((product) => product.stockStatus.replaceAll("_", " ")) }
      ];
      const cheapest = [...products].sort((a, b) => a.price - b.price)[0];
      const mostMemory = [...products].sort((a, b) => memoryGb(b.ram) - memoryGb(a.ram))[0];
      const mostStorage = [...products].sort((a, b) => storageGb(b.storage) - storageGb(a.storage))[0];
      const comparison = {
        products,
        rows,
        best: [
          { label: "Lowest price", productId: cheapest.id, productName: cheapest.name, value: formatMoney(cheapest.price) },
          { label: "Most memory", productId: mostMemory.id, productName: mostMemory.name, value: mostMemory.ram },
          { label: "Most storage", productId: mostStorage.id, productName: mostStorage.name, value: mostStorage.storage }
        ]
      };
      const valid = comparison.products.length === ids.length;
      return output(
        `Compared ${products.map((product) => product.name).join(", ")} on ${rows.length} attributes.`,
        comparison,
        `Comparison contains the ${ids.length} requested products`,
        valid ? `${comparison.products.length} products present` : "A product is missing",
        valid,
        "Every requested catalog id was matched by the stored comparison.",
        { comparison }
      );
    }
  },
  {
    id: "investigate_payment_failure",
    label: "Investigate payment failure",
    description: "Read a transaction\u2019s stored gateway response and explain the failure.",
    permission: "payments.investigate",
    destructive: false,
    execute: async ({ repo: repo2, user, params }) => {
      const transactionId = str(params.transactionId).toUpperCase();
      if (!transactionId) throw badRequest("A transaction ID is required.");
      const payment2 = await repo2.payments.findByTransactionId(transactionId);
      if (!payment2) throw notFound(`No transaction matches ${transactionId}.`);
      if (user.role === "employee" && payment2.assignedTo !== user.id) {
        throw forbidden(`${transactionId} is outside the transactions assigned to you.`);
      }
      const available = payment2.status === "failed" && Boolean(payment2.failureReason);
      const reasons = payment2.failureReason ? payment2.failureReason.split(";").map((reason) => reason.trim()).filter(Boolean) : [];
      const explanation = payment2.status !== "failed" ? `${payment2.transactionId} is ${payment2.status}; the stored record contains no failure to explain.` : payment2.failureReason ? `${payment2.transactionId} failed because the gateway reported: ${payment2.failureReason}. Customer ${payment2.customerName}, ${formatMoney(payment2.amount)} via ${payment2.method} on ${formatDate(payment2.createdAt)}.` : `${payment2.transactionId} is marked failed, but no failure reason or gateway message was stored, so the cause cannot be determined from this record.`;
      const analysis = {
        transactionId: payment2.transactionId,
        available,
        reasons,
        explanation,
        gatewayResponse: payment2.gatewayResponse,
        status: payment2.status
      };
      const accurate = payment2.status !== "failed" || (payment2.failureReason ? explanation.includes(payment2.failureReason) : explanation.includes("no failure reason"));
      return output(
        available ? `Explained ${payment2.transactionId} from its stored gateway response.` : `Opened ${payment2.transactionId}; no failure reason is stored.`,
        payment2,
        `Explanation matches the stored record for ${payment2.transactionId}`,
        accurate ? "Yes, compared with failureReason and status" : "Explanation diverged from the record",
        accurate,
        "The explanation was built only from stored fields.",
        { analysis }
      );
    }
  },
  {
    id: "generate_sales_report",
    label: "Generate sales report",
    description: "Aggregate paid payments into a persisted sales report.",
    permission: "reports.generate",
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params);
      const payments = context.deps.fetch_payments?.payments;
      const products = context.deps.fetch_products?.products;
      if (!payments || !products) throw badRequest("Sales report generation needs fetched payments and products.");
      const computed = computeSalesReport(payments, products, from, to);
      const report = await buildReport2(context, "sales", computed.title, computed.summary, computed.chart, computed.table, from, to);
      const stored = await context.repo.reports.findById(report.id);
      const paid = payments.filter((payment2) => payment2.status === "paid" && inRange(payment2.createdAt, from, to));
      const valid = Boolean(stored) && stored?.table.rows.length === computed.table.rows.length && stored?.summary[0]?.value === computed.summary[0]?.value;
      return output(
        `Generated \u201C${report.title}\u201D from ${paid.length} paid payments.`,
        report,
        `Report ${report.id} exists with matching totals`,
        valid ? `Re-read ${report.id}; totals and rows match` : "Stored report diverged from the computed figures",
        valid,
        "The saved report was re-read and compared with the aggregation.",
        { report: stored ?? report, table: computed.table }
      );
    }
  },
  {
    id: "generate_payment_report",
    label: "Generate payment report",
    description: "Aggregate transactions and failures into a persisted payment report.",
    permission: "reports.generate",
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params);
      const payments = context.deps.fetch_payments?.payments;
      if (!payments) throw badRequest("A payment report needs fetched payments.");
      const computed = computePaymentReport(payments, from, to);
      const report = await buildReport2(context, "payments", computed.title, computed.summary, computed.chart, computed.table, from, to);
      const stored = await context.repo.reports.findById(report.id);
      const failed = payments.filter(
        (payment2) => payment2.status === "failed" && inRange(payment2.createdAt, from, to)
      );
      const valid = Boolean(stored) && stored?.table.rows.length === failed.length;
      return output(
        `Generated \u201C${report.title}\u201D with ${failed.length} failed transactions.`,
        report,
        `Report ${report.id} lists all ${failed.length} failures`,
        valid ? `Re-read ${report.id}; every failure is present` : "Stored failure rows do not match the records",
        valid,
        "Failure rows were counted again from the database after saving.",
        { report: stored ?? report, table: computed.table }
      );
    }
  },
  {
    id: "generate_product_report",
    label: "Generate product report",
    description: "Rank products by real attributed revenue over a date range.",
    permission: "reports.generate",
    destructive: false,
    execute: async (context) => {
      const { from, to } = requireValidRange(context.params);
      const payments = context.deps.fetch_payments?.payments;
      const products = context.deps.fetch_products?.products;
      if (!payments || !products) throw badRequest("A product report needs fetched payments and products.");
      const computed = computeProductReport(payments, products, from, to);
      const report = await buildReport2(context, "products", computed.title, computed.summary, computed.chart, computed.table, from, to);
      const stored = await context.repo.reports.findById(report.id);
      const valid = Boolean(stored) && stored?.table.rows.length === computed.table.rows.length;
      return output(
        `Generated \u201C${report.title}\u201D ranking ${computed.table.rows.length} products.`,
        report,
        `Report ${report.id} exists and ranks the sold products`,
        valid ? `Re-read ${report.id}; ranked rows match` : "Stored ranking diverged from the aggregation",
        valid,
        "Re-read the stored report after writing it.",
        { report: stored ?? report, table: computed.table }
      );
    }
  },
  {
    id: "export_report",
    label: "Export report",
    description: "Write a CSV or PDF export and record it on the report.",
    permission: "reports.export",
    destructive: false,
    execute: async ({ repo: repo2, params, deps }) => {
      const format = (str(params.format) || "csv").toLowerCase();
      if (format !== "csv" && format !== "pdf") throw badRequest("Choose CSV or PDF for the export.");
      let report = deps.export_report?.report ?? null;
      if (!report) {
        for (const dependency of Object.values(deps)) {
          if (dependency.report) report = dependency.report;
        }
      }
      const reportIdFromParams = str(params.reportId);
      if (!report && reportIdFromParams) report = await repo2.reports.findById(reportIdFromParams);
      if (!report) throw badRequest("There is no report to export yet.");
      const bytes = format === "csv" ? new TextEncoder().encode(reportToCsv(report)).byteLength : reportToPdf(report).byteLength;
      const fileName = `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`;
      const updated = await repo2.reports.update(report.id, {
        exports: [...report.exports, { format, createdAt: (/* @__PURE__ */ new Date()).toISOString(), bytes, fileName }]
      });
      const stored = await repo2.reports.findById(report.id);
      const saved = stored?.exports.find((entry) => entry.format === format && entry.bytes === bytes);
      const valid = Boolean(saved) && bytes > 0;
      return output(
        `Exported \u201C${report.title}\u201D as ${format.toUpperCase()} (${bytes.toLocaleString()} bytes).`,
        saved ?? null,
        `An export entry for ${fileName} is stored on the report`,
        valid ? `Re-read ${report.id}; ${format.toUpperCase()} entry found` : "Export entry missing after write",
        valid,
        "The export record was read back from the report.",
        {
          report: updated ?? report,
          export: { fileName, format, bytes, reportId: report.id }
        }
      );
    }
  },
  {
    id: "update_product",
    label: "Update product",
    description: "Change a product\u2019s price or stock status, then read it back.",
    permission: "products.write",
    destructive: false,
    execute: async ({ repo: repo2, params }) => {
      const productId = str(params.productId);
      if (!productId) throw badRequest("A product id is required.");
      const existing = await repo2.products.findById(productId);
      if (!existing) throw notFound(`No product matches ${productId}.`);
      const price = optionalNumber(params.price);
      const stockStatus = str(params.stockStatus);
      const patch = { updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
      if (price !== null) {
        if (price <= 0 || price > 1e7) throw badRequest("Price must be between \u20B91 and \u20B91,00,00,000.");
        patch.price = Math.round(price);
      }
      if (stockStatus) {
        if (!STOCK_STATUSES.includes(stockStatus)) throw badRequest(`Unsupported stock status \u201C${stockStatus}\u201D.`);
        patch.stockStatus = stockStatus;
      }
      if (price === null && !stockStatus) throw badRequest("Provide a new price or stock status.");
      const updated = await repo2.products.update(productId, patch);
      const stored = await repo2.products.findById(productId);
      const valid = Boolean(stored) && (patch.price === void 0 || stored?.price === patch.price) && (patch.stockStatus === void 0 || stored?.stockStatus === patch.stockStatus);
      return output(
        `Updated ${existing.name}${patch.price ? ` to ${formatMoney(patch.price)}` : ""}${patch.stockStatus ? ` \xB7 ${patch.stockStatus.replaceAll("_", " ")}` : ""}.`,
        stored ?? updated,
        `Stored product reflects ${Object.keys(patch).filter((key) => key !== "updatedAt").join(" and ")}`,
        valid ? "Re-read product matches the requested values" : "Stored product did not match the request",
        valid,
        "The product was re-read from the database after the update.",
        { products: stored ? [stored] : [] }
      );
    }
  },
  {
    id: "delete_product",
    label: "Delete product",
    description: "Permanently remove a product. Destructive and admin-only.",
    permission: "products.delete",
    destructive: true,
    execute: async ({ repo: repo2, params }) => {
      const productId = str(params.productId);
      if (!productId) throw badRequest("A product id is required.");
      const existing = await repo2.products.findById(productId);
      if (!existing) throw notFound(`No product matches ${productId}.`);
      const removed = await repo2.products.remove(productId);
      const stored = await repo2.products.findById(productId);
      const valid = removed && stored === null;
      return output(
        `Deleted ${existing.name} from the catalog.`,
        { id: productId, name: existing.name },
        `Product ${productId} no longer exists`,
        valid ? "Re-read returned no record" : "Product still readable after deletion",
        valid,
        "A second read confirmed the deletion.",
        { deleted: 1, products: [existing] }
      );
    }
  },
  {
    id: "delete_payments",
    label: "Delete payment records",
    description: "Erase every transaction record. Destructive and admin-only.",
    permission: "payments.delete",
    destructive: true,
    execute: async ({ repo: repo2 }) => {
      const before = await repo2.payments.list();
      const removed = await repo2.payments.removeAll();
      const after = await repo2.payments.list();
      const valid = after.length === 0 && removed === before.length;
      return output(
        `Deleted ${removed} payment record${removed === 1 ? "" : "s"}.`,
        { deleted: removed },
        "The payments collection is empty",
        valid ? `Re-read returned 0 records (deleted ${removed})` : `${after.length} records remain`,
        valid,
        "The collection was counted again after deletion.",
        { deleted: removed }
      );
    }
  }
];
var ACTION_MAP = new Map(ACTIONS.map((action) => [action.id, action]));
function getAction(id) {
  return ACTION_MAP.get(id);
}
function paramsForAction(_id, filters) {
  const dateRange = filters.dateRange ?? {};
  const base2 = {
    from: dateRange.start ?? "",
    to: dateRange.end ?? "",
    status: filters.status ?? "",
    search: filters.search ?? "",
    maxPrice: filters.maxPrice,
    minPrice: filters.minPrice,
    category: filters.category,
    brand: filters.brand,
    sort: filters.sort,
    productIds: filters.productIds,
    productId: filters.productId,
    transactionId: filters.transactionId,
    price: filters.price,
    stockStatus: filters.stockStatus,
    format: filters.format,
    reportId: filters.reportId
  };
  return base2;
}
function filterSingle(product, params) {
  const search = str(params.search).toLowerCase();
  const category = str(params.category).toLowerCase();
  const brand = str(params.brand).toLowerCase();
  const maxPrice = optionalNumber(params.maxPrice);
  const minPrice = optionalNumber(params.minPrice);
  if (category && product.category.toLowerCase() !== category) return false;
  if (brand && product.brand.toLowerCase() !== brand) return false;
  if (maxPrice !== null && product.price > maxPrice) return false;
  if (minPrice !== null && product.price < minPrice) return false;
  if (search) {
    const haystack = [product.name, product.brand, product.category, product.processor, product.description].join(" ").toLowerCase();
    if (!haystack.includes(search)) return false;
  }
  return true;
}

// server/engine/intent.ts
var ENTITIES = ["products", "payments", "reports", "unknown"];
var ACTION_IDS = ACTIONS.map((action) => action.id);
var SYSTEM_PROMPT = `You are the intent interpreter for WebIntentOS, an intent-driven business operations app.
Convert the user's request into ONE JSON object. Never execute anything and never decide permissions.

Available actions (requiredActions MUST use only these ids):
${ACTIONS.map((action) => `- ${action.id}: ${action.description}`).join("\n")}

Return exactly this JSON shape:
{
  "intent": "snake_case_intent_name",
  "entity": "products" | "payments" | "reports" | "unknown",
  "operation": "short_snake_case_operation",
  "filters": {
    "dateRange": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD" } | null,
    "status": "paid" | "failed" | "pending" | "refunded" | null,
    "search": "string or null",
    "maxPrice": number or null,
    "minPrice": number or null,
    "category": "string or null",
    "brand": "string or null",
    "sort": "price_asc" | "price_desc" | "name" | null,
    "productIds": ["catalog product ids"] or null,
    "transactionId": "TXN\u2026" or null,
    "productId": "catalog product id" or null,
    "price": number or null,
    "stockStatus": "in_stock" | "low_stock" | "out_of_stock" | null,
    "format": "csv" | "pdf" | null
  },
  "requiredActions": ["one or more action ids"],
  "requiresClarification": boolean,
  "clarificationQuestion": "string or null",
  "confidence": number between 0 and 1
}

Rules:
- requiredActions must be the minimal set needed, in a sensible order. Include fetch_* actions before transforms and generate_* actions.
- Use generate_sales_report, generate_payment_report or generate_product_report when a report is requested.
- Use investigate_payment_failure only when a specific transaction is being diagnosed.
- Use compare_products only when at least two concrete catalog products can be identified. Otherwise set requiresClarification and ask which products.
- If the request is missing essential identifiers, ask one short clarification question and keep requiredActions minimal.
- Never invent product ids, transactions, amounts or failure reasons.
- Do not answer with prose, markdown fences or any keys outside the JSON shape.`;
function extractText(payload) {
  const object = payload;
  const choices = object?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  const candidates = object?.candidates;
  const geminiText = candidates?.[0]?.content?.parts?.map((part) => part.text).find((text) => typeof text === "string");
  return typeof geminiText === "string" ? geminiText : null;
}
async function callLLM(text, products) {
  const ai = getAiConfig();
  if (!ai.configured) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2e4);
  const catalog = products.map((product) => ({ id: product.id, name: product.name, brand: product.brand }));
  const userPrompt = `Catalog products:
${JSON.stringify(catalog)}

User request:
${text}`;
  try {
    let url;
    let init;
    if (ai.provider === "gemini") {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${ai.geminiModel}:generateContent?key=${ai.geminiKey}`;
      init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: { temperature: 0, responseMimeType: "application/json" }
        })
      };
    } else {
      url = `${ai.openaiBaseUrl}/chat/completions`;
      init = {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${ai.openaiKey}` },
        signal: controller.signal,
        body: JSON.stringify({
          model: ai.openaiModel,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: userPrompt }
          ]
        })
      };
    }
    const response = await fetch(url, init);
    if (!response.ok) {
      console.warn(`[intent] ${ai.provider} returned ${response.status}; using the deterministic parser`);
      return null;
    }
    const raw = extractText(await response.json());
    if (!raw) return null;
    const cleaned = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    return JSON.parse(cleaned);
  } catch (error) {
    console.warn(`[intent] ${ai.provider} call failed (${error.message}); using the deterministic parser`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
function validateLLM(raw) {
  const entity = ENTITIES.includes(raw.entity) ? raw.entity : "unknown";
  const actions = Array.isArray(raw.requiredActions) ? [...new Set(raw.requiredActions.filter((id) => typeof id === "string" && ACTION_IDS.includes(id)))] : [];
  if (!actions.length) return null;
  const filters = raw.filters && typeof raw.filters === "object" && !Array.isArray(raw.filters) ? raw.filters : {};
  const confidence = typeof raw.confidence === "number" && Number.isFinite(raw.confidence) ? raw.confidence : 0.75;
  return {
    intent: typeof raw.intent === "string" && raw.intent.trim() ? raw.intent.trim() : actions[0],
    entity,
    operation: typeof raw.operation === "string" && raw.operation.trim() ? raw.operation.trim() : "execute",
    filters,
    requiredActions: actions,
    requiresClarification: false,
    clarificationQuestion: null,
    destructive: false,
    source: "llm",
    confidence: Math.min(0.99, Math.max(0, confidence)),
    explanation: typeof raw.clarificationQuestion === "string" ? raw.clarificationQuestion : ""
  };
}
var MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december"
];
function iso(date) {
  return date.toISOString().slice(0, 10);
}
function monthRange(year, month) {
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 0));
  return { start: iso(start), end: iso(end) };
}
function extractDateRange(text, now2) {
  const explicit = [...text.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].map((match) => match[1]);
  if (explicit.length >= 2) return { start: explicit[0], end: explicit[1] };
  if (/\blast\s+month\b|\bprevious\s+month\b/.test(text)) {
    const previous = new Date(Date.UTC(now2.getUTCFullYear(), now2.getUTCMonth() - 1, 1));
    return monthRange(previous.getUTCFullYear(), previous.getUTCMonth());
  }
  if (/\bthis\s+month\b/.test(text)) {
    return { start: monthRange(now2.getUTCFullYear(), now2.getUTCMonth()).start, end: iso(now2) };
  }
  const lastDays = text.match(/\blast\s+(\d{1,2})\s+days\b/);
  if (lastDays) {
    const days = Math.min(90, Number(lastDays[1]));
    const start = new Date(Date.UTC(now2.getUTCFullYear(), now2.getUTCMonth(), now2.getUTCDate() - (days - 1)));
    return { start: iso(start), end: iso(now2) };
  }
  const monthMatch = text.match(
    new RegExp(`\\b(${MONTHS.join("|")})\\b(?:\\s+(20\\d{2}))?`)
  );
  if (monthMatch) {
    const month = MONTHS.indexOf(monthMatch[1]);
    let year = monthMatch[2] ? Number(monthMatch[2]) : now2.getUTCFullYear();
    if (!monthMatch[2] && month > now2.getUTCMonth()) year -= 1;
    return monthRange(year, month);
  }
  return null;
}
function findProducts(text, products) {
  const normalized = text.toLowerCase();
  const aliases = {
    prd_dell_xps14: ["xps", "dell"],
    prd_apple_air: ["macbook", "apple air"],
    prd_thinkpad_x1: ["thinkpad", "x1 carbon"],
    prd_hp_spectre: ["spectre"],
    prd_asus_zenbook: ["zenbook"],
    prd_acer_swift: ["swift go", "acer swift"],
    prd_lenovo_loq: ["loq"],
    prd_msi_prestige: ["prestige"],
    prd_razer_blade: ["razer", "blade"],
    prd_surface7: ["surface laptop", "surface 7"],
    prd_acer_aspire3: ["aspire 3"],
    prd_hp_15s: ["hp 15"]
  };
  return products.filter((product) => {
    if (normalized.includes(product.name.toLowerCase())) return true;
    return (aliases[product.id] ?? []).some((alias) => normalized.includes(alias));
  });
}
function extractTransaction(text) {
  const match = text.match(/\btxn[\s-]?(\d+)\b/i);
  return match ? `TXN${match[1]}` : null;
}
function extractMaxPrice(text) {
  const match = text.match(/(?:below|under|less than|up to|upto|cheaper than)\s*(?:₹|rs\.?|inr)?\s*([\d,]+)/i);
  if (!match) return null;
  const value = Number(match[1].replaceAll(",", ""));
  return Number.isFinite(value) ? value : null;
}
function detectStatus(text) {
  if (/\bfailed?\b|\bdeclined\b/.test(text)) return "failed";
  if (/\bpaid\b|\bsuccessful\b|\bcaptured\b/.test(text)) return "paid";
  if (/\bpending\b|\bawaiting\b/.test(text)) return "pending";
  if (/\brefunded?\b/.test(text)) return "refunded";
  return null;
}
function detectSort(text) {
  if (/cheapest|lowest price|price low|ascending/.test(text)) return "price_asc";
  if (/most expensive|highest price|price high|descending/.test(text)) return "price_desc";
  if (/by name|alphabetical/.test(text)) return "name";
  return null;
}
function cleanFilters(filters) {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== null && value !== "" && value !== void 0)
  );
}
function base(intent, entity, operation, filters, requiredActions, explanation, confidence) {
  return {
    intent,
    entity,
    operation,
    filters: cleanFilters(filters),
    requiredActions,
    requiresClarification: false,
    clarificationQuestion: null,
    destructive: false,
    source: "deterministic",
    confidence,
    explanation
  };
}
function deterministicIntent(text, products, now2 = /* @__PURE__ */ new Date()) {
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  const range = extractDateRange(normalized, now2);
  const dateFilters = range ? { dateRange: range } : {};
  const transactionId = extractTransaction(text);
  const status = detectStatus(normalized);
  const compared = findProducts(text, products);
  const productIds = compared.map((product) => product.id);
  const maxPrice = extractMaxPrice(normalized);
  const catalogIds = [...text.matchAll(/\bprd_[a-z0-9_]+/gi)].map((match) => match[0]);
  const sort = detectSort(normalized);
  const wantsExport = /\bexport\b|\bdownload\b|\bcsv\b|\bpdf\b/.test(normalized);
  const exportFormat = /pdf/.test(normalized) ? "pdf" : "csv";
  if (/\b(delete|remove|wipe|clear|erase)\b/.test(normalized) && /\bpayments?\b|\btransactions?\b/.test(normalized)) {
    return {
      ...base(
        "delete_payments",
        "payments",
        "delete",
        { all: true },
        ["delete_payments"],
        "Removal of every payment record is a destructive, admin-only operation.",
        0.92
      ),
      destructive: true
    };
  }
  if (/\b(delete|remove)\b/.test(normalized) && /\bproduct\b|\blaptop\b/.test(normalized)) {
    const product = compared[0];
    const intent = base(
      "delete_product",
      "products",
      "delete",
      product ? { productId: product.id } : {},
      product ? ["delete_product"] : [],
      product ? `Deletion of ${product.name}.` : "A product must be identified before it can be deleted.",
      0.85
    );
    if (!product) {
      intent.requiresClarification = true;
      intent.clarificationQuestion = "Which product should be deleted? Name it exactly as it appears in the catalog.";
    }
    return { ...intent, destructive: true };
  }
  if (/\bupdate\b|\bchange\b|\bset\b/.test(normalized) && /\bproduct\b|\blaptop\b|\bprice\b|\bstock\b/.test(normalized)) {
    const product = compared[0];
    const priceMatch = normalized.match(/(?:to|at|price of)\s*(?:₹|rs\.?|inr)?\s*([\d,]{4,})/);
    const price = priceMatch ? Number(priceMatch[1].replaceAll(",", "")) : null;
    const stock = /out of stock/.test(normalized) ? "out_of_stock" : /low stock/.test(normalized) ? "low_stock" : /in stock|restock/.test(normalized) ? "in_stock" : null;
    if (!product || !price && !stock) {
      return {
        ...base("update_product", "products", "update", {}, [], "The product update is incomplete.", 0.5),
        requiresClarification: true,
        clarificationQuestion: !product ? "Which product should I update, and what should its new price or stock status be?" : `What should change on ${product.name}: price or stock status?`
      };
    }
    return base(
      "update_product",
      "products",
      "update",
      { productId: product.id, ...price ? { price } : {}, ...stock ? { stockStatus: stock } : {} },
      ["update_product"],
      `Update ${product.name}${price ? ` to \u20B9${price.toLocaleString("en-IN")}` : ""}${stock ? ` with stock ${stock.replaceAll("_", " ")}` : ""}.`,
      0.86
    );
  }
  if (/\b(why|reason|investigate|failed?|declined)\b/.test(normalized) && /payment|transaction|txn/.test(normalized) && transactionId) {
    return base(
      "investigate_payment_failure",
      "payments",
      "investigate",
      { transactionId },
      ["investigate_payment_failure"],
      `Diagnose ${transactionId} using only its stored gateway record.`,
      0.93
    );
  }
  if (/\bcompare\b/.test(normalized)) {
    if (productIds.length + catalogIds.length < 2) {
      return {
        ...base("compare_products", "products", "compare", {}, [], "A comparison needs at least two catalog products.", 0.6),
        requiresClarification: true,
        clarificationQuestion: "Which products would you like to compare? Name at least two, for example \u201CDell XPS 14\u201D and \u201CApple MacBook Air M3\u201D."
      };
    }
    const ids = [.../* @__PURE__ */ new Set([...productIds, ...catalogIds])];
    return base(
      "compare_products",
      "products",
      "compare",
      { productIds: ids },
      ["compare_products"],
      `Compare ${compared.map((product) => product.name).join(", ")} on price, memory, processor and storage.`,
      0.94
    );
  }
  if (/\breport\b/.test(normalized)) {
    const productReport = /top[- ]?perform|best[- ]?sell|product performance|top product/.test(normalized);
    const paymentReport = /payment|transaction|failure|failed/.test(normalized);
    const salesReport = /sales|revenue|income/.test(normalized);
    if (!productReport && !paymentReport && !salesReport) {
      return {
        ...base("generate_report", "reports", "generate", dateFilters, [], "The report type is ambiguous.", 0.45),
        requiresClarification: true,
        clarificationQuestion: "Which report should I generate: a sales report, a payment report, or a product performance report?"
      };
    }
    const targetRange = range ?? (() => {
      const previous = new Date(Date.UTC(now2.getUTCFullYear(), now2.getUTCMonth() - 1, 1));
      return monthRange(previous.getUTCFullYear(), previous.getUTCMonth());
    })();
    const filters = { dateRange: targetRange };
    if (paymentReport && status) filters.status = status;
    const actions = [];
    if (productReport) {
      actions.push("generate_product_report");
    } else if (paymentReport) {
      actions.push("fetch_payments");
      if (status) actions.push("filter_payments");
      actions.push("generate_payment_report");
    } else {
      actions.push("generate_sales_report");
    }
    if (wantsExport) actions.push("export_report");
    const type = productReport ? "product performance" : paymentReport ? "payment" : "sales";
    return base(
      `generate_${productReport ? "product" : paymentReport ? "payment" : "sales"}_report`,
      "reports",
      status ? "filter_and_generate_report" : "aggregate_and_generate",
      { ...filters, ...wantsExport ? { format: exportFormat } : {} },
      [...new Set(actions)],
      `Build a ${type} report for ${targetRange.start} to ${targetRange.end}${wantsExport ? ` and export it as ${exportFormat.toUpperCase()}` : ""}.`,
      0.9
    );
  }
  if (/\bpayments?\b|\btransactions?\b/.test(normalized)) {
    const filters = { ...dateFilters };
    if (status) filters.status = status;
    if (transactionId) filters.search = transactionId;
    return base(
      "list_payments",
      "payments",
      "filter",
      filters,
      status ? ["fetch_payments", "filter_payments"] : ["fetch_payments"],
      `Fetch ${status ? `${status} ` : ""}payments${range ? ` from ${range.start} to ${range.end}` : ""}.`,
      0.9
    );
  }
  if (/\bproducts?\b|\blaptops?\b|\bcatalog\b/.test(normalized)) {
    const filters = {};
    if (maxPrice !== null) filters.maxPrice = maxPrice;
    if (sort) filters.sort = sort;
    if (/\bgaming\b/.test(normalized)) filters.category = "Gaming";
    if (/\bbusiness\b/.test(normalized)) filters.category = "Business";
    if (/\bultrabook/.test(normalized)) filters.category = "Ultrabook";
    if (/\beveryday\b/.test(normalized)) filters.category = "Everyday";
    const hasFilter = Object.keys(filters).length > 0;
    return base(
      hasFilter ? "filter_products" : "search_products",
      "products",
      "filter",
      filters,
      [hasFilter ? "filter_products" : "search_products"],
      hasFilter ? "Filter the catalog using the requested constraints." : "Search the product catalog.",
      0.82
    );
  }
  return {
    ...base("unsupported", "unknown", "none", {}, [], "This request does not map to a registered action.", 0),
    requiresClarification: true,
    clarificationQuestion: "I can work with products, payments and reports. Try \u201CFind failed payments from November\u201D or \u201CCompare the Dell XPS 14 and MacBook Air M3\u201D."
  };
}
function clarify(interpretation, products) {
  const next = { ...interpretation };
  const actions = next.requiredActions.filter((id) => getAction(id));
  next.requiredActions = [...new Set(actions)];
  next.destructive = next.requiredActions.some((id) => getAction(id)?.destructive);
  if (!next.requiredActions.length) {
    next.requiresClarification = true;
    next.clarificationQuestion = next.clarificationQuestion ?? "I can work with products, payments and reports. What would you like to do?";
    return next;
  }
  if (next.requiredActions.includes("compare_products")) {
    const ids = Array.isArray(next.filters.productIds) ? next.filters.productIds : [];
    const known = ids.filter((id) => products.some((product) => product.id === id));
    next.filters.productIds = known;
    if (known.length < 2) {
      next.requiresClarification = true;
      next.clarificationQuestion = next.clarificationQuestion ?? "Which products would you like to compare? Name at least two from the catalog.";
    }
  }
  if (next.requiredActions.includes("investigate_payment_failure") && !next.filters.transactionId) {
    next.requiresClarification = true;
    next.clarificationQuestion = next.clarificationQuestion ?? "Which transaction should I investigate? Send the transaction ID, for example TXN1024.";
  }
  if ((next.requiredActions.includes("update_product") || next.requiredActions.includes("delete_product")) && !next.filters.productId) {
    next.requiresClarification = true;
    next.clarificationQuestion = next.clarificationQuestion ?? "Which catalog product should I change?";
  }
  if (next.requiresClarification && !next.clarificationQuestion) {
    next.clarificationQuestion = "I need one more detail before I can run this safely.";
  }
  return next;
}
async function interpret(text, repo2) {
  const products = await repo2.products.list();
  const ai = getAiConfig();
  if (ai.configured) {
    const raw = await callLLM(text, products);
    if (raw) {
      const validated = validateLLM(raw);
      if (validated) {
        return clarify({ ...validated, explanation: `${ai.model} interpretation, validated against the action registry.` }, products);
      }
      console.warn("[intent] LLM output failed validation; using the deterministic parser");
    }
  }
  return clarify(deterministicIntent(text, products), products);
}

// server/engine/planner.ts
var ORDER = [
  "fetch_payments",
  "fetch_products",
  "filter_payments",
  "search_products",
  "filter_products",
  "compare_products",
  "investigate_payment_failure",
  "generate_sales_report",
  "generate_payment_report",
  "generate_product_report",
  "export_report",
  "update_product",
  "delete_product",
  "delete_payments"
];
var GENERATORS = ["generate_sales_report", "generate_payment_report", "generate_product_report"];
function buildPlan(interpretation) {
  const ids = new Set(interpretation.requiredActions.filter((id) => getAction(id)));
  if (ids.has("generate_sales_report") || ids.has("generate_product_report")) {
    ids.add("fetch_payments");
    ids.add("fetch_products");
  }
  if (ids.has("generate_payment_report")) ids.add("fetch_payments");
  if (ids.has("filter_payments")) ids.add("fetch_payments");
  if (ids.has("export_report") && !GENERATORS.some((id) => ids.has(id))) {
    const generator = interpretation.intent.includes("payment") ? "generate_payment_report" : interpretation.intent.includes("product") ? "generate_product_report" : "generate_sales_report";
    ids.add(generator);
    ids.add("fetch_payments");
    if (generator !== "generate_payment_report") ids.add("fetch_products");
  }
  const actions = [...ids].sort((a, b) => {
    const aIndex = ORDER.indexOf(a);
    const bIndex = ORDER.indexOf(b);
    return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex);
  });
  const steps = [
    {
      id: "permission",
      label: "Validate permissions",
      description: "The backend checks every required permission for your role before any data is read.",
      kind: "permission",
      actionId: null,
      dependsOn: [],
      permission: null,
      destructive: false
    }
  ];
  for (const id of actions) {
    const action = getAction(id);
    if (!action) continue;
    const dependsOn = ["permission"];
    if (id === "filter_payments") dependsOn.push("fetch_payments");
    if (id === "generate_sales_report" || id === "generate_product_report") {
      dependsOn.push("fetch_payments", "fetch_products");
    }
    if (id === "generate_payment_report" && ids.has("filter_payments")) dependsOn.push("filter_payments");
    if (id === "export_report") {
      const generator = actions.find((actionId) => GENERATORS.includes(actionId));
      if (generator) dependsOn.push(generator);
    }
    steps.push({
      id,
      label: action.label,
      description: action.description,
      kind: "action",
      actionId: id,
      dependsOn,
      permission: action.permission,
      destructive: action.destructive
    });
  }
  const actionIds = steps.filter((step2) => step2.kind === "action").map((step2) => step2.id);
  steps.push({
    id: "verify",
    label: "Verify final state",
    description: "Re-read the affected records and compare them with the expected result.",
    kind: "verify",
    actionId: null,
    dependsOn: actionIds,
    permission: null,
    destructive: false
  });
  steps.push({
    id: "audit",
    label: "Save execution history",
    description: "Append the verified execution to the audit trail.",
    kind: "audit",
    actionId: null,
    dependsOn: ["verify"],
    permission: null,
    destructive: false
  });
  return steps;
}
function planPermissions(steps) {
  return [
    ...new Set(
      steps.map((step2) => step2.permission).filter((permission) => Boolean(permission))
    )
  ];
}
function isDestructive(steps) {
  return steps.some((step2) => step2.destructive);
}

// server/services/permissions.ts
async function rolePermissions(repo2, role) {
  const records = await repo2.permissions.list();
  const forRole = new Map(records.filter((r) => r.role === role).map((r) => [r.permission, r.allowed]));
  const granted2 = PERMISSIONS.filter((definition) => forRole.get(definition.key) ?? definition.defaults[role]);
  return new Set(granted2.map((definition) => definition.key));
}
function has(permissions, key) {
  return permissions.has(key);
}
async function permissionMatrix(repo2) {
  const records = await repo2.permissions.list();
  return PERMISSIONS.map((definition) => {
    const roles = {
      admin: defaultPermission("admin", definition.key),
      manager: defaultPermission("manager", definition.key),
      employee: defaultPermission("employee", definition.key)
    };
    for (const record of records.filter((r) => r.permission === definition.key)) {
      roles[record.role] = record.allowed;
    }
    return {
      id: `perm_${definition.key.replace(".", "_")}`,
      key: definition.key,
      label: definition.label,
      group: definition.group,
      description: definition.description,
      roles
    };
  });
}

// server/services/audit.ts
async function recordAudit(repo2, input) {
  const entry = {
    id: `aud_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    userId: input.user.id,
    userEmail: input.user.email,
    role: input.user.role,
    intent: input.intent,
    actionId: input.actionId,
    actionLabel: input.actionLabel,
    workflowId: input.workflowId,
    params: input.params ?? {},
    permission: input.permission ?? null,
    result: input.result,
    message: input.message,
    verification: input.verification ?? "not_run",
    error: input.error ?? null
  };
  await repo2.audit.create(entry);
  return entry;
}

// server/engine/retry.ts
var MAX_ATTEMPTS = 2;
var RETRY_DELAY_MS = 120;
function isTransient(error) {
  return error instanceof ApiError && error.retryable && error.status >= 500;
}
var delay = (ms) => new Promise((resolve2) => setTimeout(resolve2, ms));
async function withOneRetry(task) {
  let firstError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const value = await task();
      return { ok: true, value, attempts: attempt, recovered: attempt > 1, firstError };
    } catch (error) {
      if (!isTransient(error)) {
        return { ok: false, error, attempts: attempt, recovered: false, firstError };
      }
      if (attempt === MAX_ATTEMPTS) {
        return { ok: false, error, attempts: attempt, recovered: false, firstError };
      }
      firstError = { code: error.code, message: error.message };
      await delay(RETRY_DELAY_MS);
    }
  }
  return { ok: false, error: new Error("Retry loop ended unexpectedly."), attempts: MAX_ATTEMPTS, recovered: false, firstError };
}

// server/engine/execute.ts
var now = () => (/* @__PURE__ */ new Date()).toISOString();
function emptyResult() {
  return {
    summary: "",
    table: null,
    comparison: null,
    products: null,
    payments: null,
    report: null,
    export: null,
    deleted: null,
    analysis: null
  };
}
function mergeResult(current2, next) {
  const merged = current2 ?? emptyResult();
  merged.summary = next.summary;
  if (next.table) merged.table = next.table;
  if (next.comparison) merged.comparison = next.comparison;
  if (next.products) merged.products = next.products;
  if (next.payments) merged.payments = next.payments;
  if (next.report) merged.report = next.report;
  if (next.export) merged.export = next.export;
  if (next.deleted !== null) merged.deleted = next.deleted;
  if (next.analysis) merged.analysis = next.analysis;
  return merged;
}
function toVerification(result) {
  return {
    status: result.passed ? "passed" : "failed",
    expected: result.expected,
    actual: result.actual,
    detail: result.detail,
    checkedAt: now()
  };
}
async function save(workflow, repo2) {
  const updated = await repo2.workflows.update(workflow.id, {
    status: workflow.status,
    steps: workflow.steps,
    error: workflow.error,
    verification: workflow.verification,
    result: workflow.result,
    awaitingStepId: workflow.awaitingStepId,
    startedAt: workflow.startedAt,
    finishedAt: workflow.finishedAt,
    durationMs: workflow.durationMs
  });
  return updated ?? workflow;
}
function skipDependents(workflow) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const step2 of workflow.steps) {
      if (step2.status !== "pending") continue;
      const blocked = step2.dependsOn.some((dependencyId) => {
        const dependency = workflow.steps.find((candidate) => candidate.id === dependencyId);
        return dependency?.status === "failed" || dependency?.status === "skipped";
      });
      if (blocked) {
        step2.status = "skipped";
        changed = true;
      }
    }
  }
}
function finish(workflow, status) {
  workflow.status = status;
  workflow.finishedAt = now();
  workflow.durationMs = workflow.startedAt ? Math.max(0, Date.parse(workflow.finishedAt) - Date.parse(workflow.startedAt)) : null;
}
async function runStep(step2, workflow, repo2, results, options) {
  step2.status = "running";
  step2.startedAt = now();
  const start = Date.now();
  if (step2.kind === "permission") {
    const required = planPermissions(
      workflow.steps.filter((candidate) => candidate.kind === "action" && candidate.permission).map((candidate) => ({
        id: candidate.id,
        label: candidate.label,
        description: candidate.description,
        kind: "action",
        actionId: candidate.actionId,
        dependsOn: candidate.dependsOn,
        permission: candidate.permission,
        destructive: candidate.destructive
      }))
    );
    const granted2 = await rolePermissions(repo2, workflow.createdBy.role);
    const missing = required.filter((permission) => !has(granted2, permission));
    step2.outputSummary = `${required.length - missing.length} of ${required.length} permissions granted`;
    step2.finishedAt = now();
    step2.durationMs = Date.now() - start;
    if (missing.length) {
      step2.status = "failed";
      const message = `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not granted to the ${workflow.createdBy.role} role.`;
      step2.error = { code: "PERMISSION_DENIED", message, retryable: false };
      step2.verification = {
        status: "failed",
        expected: `Permissions granted: ${required.join(", ")}`,
        actual: `Missing: ${missing.join(", ")}`,
        detail: "The server permission matrix denied this workflow before any data was read.",
        checkedAt: now()
      };
      workflow.error = { code: "PERMISSION_DENIED", message, retryable: false };
      workflow.verification = step2.verification;
      for (const permission of missing) {
        const owner = workflow.steps.find((candidate) => candidate.permission === permission);
        await recordAudit(repo2, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: owner?.actionId ?? null,
          actionLabel: owner?.label ?? "Validate permissions",
          workflowId: workflow.id,
          permission: { key: permission, granted: false },
          result: "denied",
          message,
          verification: "failed",
          error: "PERMISSION_DENIED"
        });
      }
      skipDependents(workflow);
      finish(workflow, "blocked");
      await save(workflow, repo2);
      return;
    }
    step2.status = "completed";
    step2.result = { granted: required };
    step2.verification = {
      status: "passed",
      expected: `Permissions granted: ${required.join(", ")}`,
      actual: `All ${required.length} granted to ${workflow.createdBy.role}`,
      detail: "Checked against the stored role permission matrix.",
      checkedAt: now()
    };
    await recordAudit(repo2, {
      user: workflow.createdBy,
      intent: workflow.request,
      actionId: "permission",
      actionLabel: "Validate permissions",
      workflowId: workflow.id,
      result: "success",
      message: step2.verification.actual,
      verification: "passed"
    });
    return;
  }
  if (step2.kind === "action") {
    const action = step2.actionId ? getAction(step2.actionId) : void 0;
    if (!action) {
      step2.status = "failed";
      step2.error = { code: "UNSUPPORTED_ACTION", message: "The action is not in the registry.", retryable: false };
      workflow.error = step2.error;
      skipDependents(workflow);
      finish(workflow, "failed");
      await save(workflow, repo2);
      return;
    }
    if (options.simulateFailAt === action.id) {
      step2.status = "failed";
      step2.error = {
        code: "UPSTREAM_TIMEOUT",
        message: "The upstream data service did not respond within 8 seconds. This failure was simulated for testing.",
        retryable: true
      };
      step2.verification = {
        status: "failed",
        expected: `${action.label} completes`,
        actual: "Upstream read timed out",
        detail: "No state was changed. Retrying is safe.",
        checkedAt: now()
      };
      workflow.error = step2.error;
      workflow.verification = step2.verification;
      await recordAudit(repo2, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params: paramsForAction(action.id, workflow.interpretation.filters),
        permission: { key: action.permission, granted: true },
        result: "failure",
        message: step2.error.message,
        verification: "failed",
        error: step2.error.message
      });
      skipDependents(workflow);
      finish(workflow, "failed");
      await save(workflow, repo2);
      return;
    }
    if (action.destructive && !options.confirmDestructive) {
      step2.status = "awaiting_approval";
      step2.outputSummary = "Waiting for explicit confirmation before a destructive change.";
      step2.finishedAt = now();
      step2.durationMs = Date.now() - start;
      workflow.status = "awaiting_approval";
      workflow.awaitingStepId = step2.id;
      await recordAudit(repo2, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params: paramsForAction(action.id, workflow.interpretation.filters),
        permission: { key: action.permission, granted: true },
        result: "pending_approval",
        message: `\u201C${action.label}\u201D needs explicit confirmation before it can run.`,
        verification: "not_run"
      });
      await save(workflow, repo2);
      return;
    }
    if (action.destructive && options.confirmDestructive) {
      const granted2 = await rolePermissions(repo2, workflow.createdBy.role);
      if (!has(granted2, action.permission)) {
        step2.status = "failed";
        step2.error = {
          code: "PERMISSION_DENIED",
          message: `Confirmation cannot override permissions: ${action.permission} is not granted.`,
          retryable: false
        };
        workflow.error = step2.error;
        await recordAudit(repo2, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: action.id,
          actionLabel: action.label,
          workflowId: workflow.id,
          permission: { key: action.permission, granted: false },
          result: "denied",
          message: step2.error.message,
          verification: "failed",
          error: "PERMISSION_DENIED"
        });
        skipDependents(workflow);
        finish(workflow, "blocked");
        await save(workflow, repo2);
        return;
      }
    }
    const params = paramsForAction(action.id, workflow.interpretation.filters);
    step2.inputSummary = Object.entries(params).filter(([, value]) => value !== "" && value !== null && value !== void 0 && value !== false).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`).join(" \xB7 ");
    let attemptsUsed = 1;
    let recoveryNote = "";
    try {
      const outcome = await withOneRetry(
        () => action.execute({
          user: workflow.createdBy,
          repo: repo2,
          params,
          deps: results,
          workflowId: workflow.id,
          intent: workflow.request
        })
      );
      attemptsUsed = outcome.attempts;
      step2.attempts = outcome.attempts;
      if (outcome.recovered && outcome.firstError) {
        recoveryNote = ` \xB7 recovered on automatic retry (${outcome.firstError.code})`;
      }
      if (!outcome.ok) throw outcome.error;
      const result = outcome.value;
      step2.finishedAt = now();
      step2.durationMs = Date.now() - start;
      step2.outputSummary = `${result.summary}${recoveryNote}`;
      step2.verification = toVerification(result.verification);
      step2.result = result;
      if (!result.verification.passed) {
        step2.status = "failed";
        step2.error = {
          code: "VERIFICATION_FAILED",
          message: `The action ran, but its result did not match the expected state. ${result.verification.detail}`,
          retryable: true
        };
        workflow.error = step2.error;
        workflow.verification = step2.verification;
        await recordAudit(repo2, {
          user: workflow.createdBy,
          intent: workflow.request,
          actionId: action.id,
          actionLabel: action.label,
          workflowId: workflow.id,
          params,
          permission: { key: action.permission, granted: true },
          result: "failure",
          message: step2.error.message,
          verification: "failed",
          error: "VERIFICATION_FAILED"
        });
        skipDependents(workflow);
        finish(workflow, "failed");
        await save(workflow, repo2);
        return;
      }
      results[step2.id] = result;
      workflow.result = mergeResult(workflow.result, result);
      workflow.verification = step2.verification;
      step2.status = "completed";
      await recordAudit(repo2, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params,
        permission: { key: action.permission, granted: true },
        result: "success",
        message: `${result.summary}${recoveryNote}`,
        verification: "passed"
      });
    } catch (error) {
      step2.finishedAt = now();
      step2.durationMs = Date.now() - start;
      const apiError = error instanceof ApiError ? error : new ApiError(500, "ACTION_FAILED", error.message || "The action failed unexpectedly.", {
        retryable: false
      });
      const attemptNote = attemptsUsed > 1 ? " Retried automatically once; both attempts failed." : "";
      const failureMessage = `${apiError.message}${attemptNote}`;
      step2.status = "failed";
      step2.attempts = attemptsUsed;
      step2.error = { code: apiError.code, message: failureMessage, retryable: apiError.retryable };
      step2.verification = {
        status: "failed",
        expected: `${action.label} completes`,
        actual: failureMessage,
        detail: apiError.retryable ? "The failure is retryable." : "The failure needs a change before retrying.",
        checkedAt: now()
      };
      workflow.error = step2.error;
      workflow.verification = step2.verification;
      await recordAudit(repo2, {
        user: workflow.createdBy,
        intent: workflow.request,
        actionId: action.id,
        actionLabel: action.label,
        workflowId: workflow.id,
        params,
        permission: { key: action.permission, granted: apiError.status !== 403 },
        result: apiError.status === 403 ? "denied" : "failure",
        message: failureMessage,
        verification: "failed",
        error: apiError.code
      });
      skipDependents(workflow);
      finish(workflow, apiError.status === 403 ? "blocked" : "failed");
      await save(workflow, repo2);
      return;
    }
    return;
  }
  if (step2.kind === "verify") {
    const actionSteps = workflow.steps.filter((candidate) => candidate.kind === "action");
    const completed2 = actionSteps.filter((candidate) => candidate.status === "completed");
    const verified = completed2.every((candidate) => candidate.verification?.status === "passed");
    const passed2 = completed2.length === actionSteps.length && verified && Boolean(workflow.result);
    step2.finishedAt = now();
    step2.durationMs = Date.now() - start;
    step2.status = passed2 ? "completed" : "failed";
    step2.verification = {
      status: passed2 ? "passed" : "failed",
      expected: "All action steps completed with passed verification and a persisted result",
      actual: `${completed2.length} of ${actionSteps.length} actions completed, result ${workflow.result ? "present" : "missing"}`,
      detail: "Independent check of every action\u2019s verification before closing the workflow.",
      checkedAt: now()
    };
    step2.outputSummary = passed2 ? "All action results and verification checks passed" : "Final state did not match the expected state";
    workflow.verification = step2.verification;
    if (!passed2) {
      step2.error = {
        code: "VERIFICATION_FAILED",
        message: "The workflow finished its actions but the final state did not verify.",
        retryable: true
      };
      workflow.error = step2.error;
      skipDependents(workflow);
      finish(workflow, "failed");
      await save(workflow, repo2);
    }
    return;
  }
  const allActionSteps = workflow.steps.filter((candidate) => candidate.kind === "action");
  const completed = allActionSteps.filter((candidate) => candidate.status === "completed");
  const passed = completed.length === allActionSteps.length;
  step2.finishedAt = now();
  step2.durationMs = Date.now() - start;
  step2.status = passed ? "completed" : "skipped";
  step2.outputSummary = passed ? "Execution summary appended to the audit trail" : "Nothing to append";
  step2.verification = {
    status: passed ? "passed" : "not_run",
    expected: "An audit entry exists for this execution",
    actual: passed ? "Entry written and read back" : "Skipped because the workflow did not complete",
    detail: "Audit entries are append-only.",
    checkedAt: now()
  };
  if (passed) {
    await recordAudit(repo2, {
      user: workflow.createdBy,
      intent: workflow.request,
      actionId: "audit",
      actionLabel: "Save execution history",
      workflowId: workflow.id,
      result: "success",
      message: workflow.result?.summary || "Workflow completed.",
      verification: "passed"
    });
  }
}
async function run(workflow, repo2, options) {
  workflow.status = "running";
  workflow.startedAt = workflow.startedAt ?? now();
  workflow.finishedAt = null;
  workflow.durationMs = null;
  workflow.error = null;
  workflow.awaitingStepId = null;
  workflow.verification = {
    status: "pending",
    expected: "All planned steps complete and verify",
    actual: "Execution in progress",
    detail: "",
    checkedAt: null
  };
  const results = {};
  for (const step2 of workflow.steps) {
    if (step2.kind === "action" && step2.status === "completed" && step2.result) {
      results[step2.id] = step2.result;
    }
  }
  while (workflow.status === "running") {
    const pending = workflow.steps.filter((step2) => step2.status === "pending");
    if (!pending.length) break;
    const ready = pending.filter(
      (step2) => step2.dependsOn.every((dependencyId) => {
        const dependency = workflow.steps.find((candidate) => candidate.id === dependencyId);
        return dependency?.status === "completed";
      })
    );
    if (!ready.length) {
      workflow.status = "failed";
      workflow.error = {
        code: "DEPENDENCY_UNRESOLVED",
        message: "The workflow could not be scheduled because a dependency never completed.",
        retryable: false
      };
      break;
    }
    await Promise.all(ready.map((step2) => runStep(step2, workflow, repo2, results, options)));
    if (workflow.status !== "running") break;
    await save(workflow, repo2);
  }
  const currentStatus = workflow.status;
  if (currentStatus === "running" || currentStatus === "awaiting_approval") {
    if (currentStatus === "running") {
      const allDone = workflow.steps.every((step2) => step2.status === "completed");
      if (allDone) {
        workflow.verification = {
          status: "passed",
          expected: "Every planned step completed and verified",
          actual: `${workflow.steps.length} of ${workflow.steps.length} steps completed`,
          detail: workflow.result?.summary || "Workflow completed.",
          checkedAt: now()
        };
        finish(workflow, "completed");
      } else {
        finish(workflow, "failed");
      }
    }
  }
  const finalStatus = workflow.status;
  if (finalStatus === "completed" && workflow.verification.status !== "passed") {
    workflow.verification = {
      status: "failed",
      expected: "Verified final state",
      actual: workflow.verification.actual,
      detail: "The workflow could not verify its final state.",
      checkedAt: now()
    };
    workflow.status = "failed";
    workflow.error = {
      code: "VERIFICATION_FAILED",
      message: "Execution finished without a passing verification.",
      retryable: true
    };
  }
  await save(workflow, repo2);
  return workflow;
}
function stepFromPlan(step2) {
  return {
    id: step2.id,
    label: step2.label,
    description: step2.description,
    kind: step2.kind,
    actionId: step2.actionId,
    dependsOn: step2.dependsOn,
    status: "pending",
    permission: step2.permission,
    destructive: step2.destructive,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    inputSummary: null,
    outputSummary: null,
    error: null,
    verification: null,
    result: null
  };
}
async function executeIntent(input) {
  const { text, user, repo: repo2 } = input;
  if (input.workflowId) {
    const workflow2 = await repo2.workflows.findById(input.workflowId);
    if (!workflow2) throw new ApiError(404, "NOT_FOUND", "That workflow does not exist.");
    if (workflow2.createdBy.id !== user.id && user.role !== "admin") {
      throw forbidden("Only the person who started this workflow (or an admin) can approve it.");
    }
    if (workflow2.status !== "awaiting_approval" || !workflow2.awaitingStepId) {
      throw conflict("This workflow is not waiting for approval.");
    }
    const step2 = workflow2.steps.find((candidate) => candidate.id === workflow2.awaitingStepId);
    if (!step2) throw conflict("The approval step is missing from the workflow.");
    step2.status = "pending";
    step2.error = null;
    step2.outputSummary = null;
    workflow2.awaitingStepId = null;
    workflow2.error = null;
    await save(workflow2, repo2);
    await recordAudit(repo2, {
      user,
      intent: workflow2.request,
      actionId: step2.actionId,
      actionLabel: "Approve destructive action",
      workflowId: workflow2.id,
      permission: step2.permission ? { key: step2.permission, granted: true } : null,
      result: "success",
      message: `${user.name} confirmed \u201C${step2.label}\u201D.`,
      verification: "not_run"
    });
    const completed = await run(workflow2, repo2, { confirmDestructive: true, simulateFailAt: null });
    return { workflow: completed, clarification: null };
  }
  const interpretation = await interpret(text, repo2);
  if (interpretation.requiresClarification) {
    return { workflow: null, clarification: interpretation.clarificationQuestion };
  }
  const plan = buildPlan(interpretation);
  const workflow = {
    id: `wf_${crypto.randomUUID().replaceAll("-", "").slice(0, 14)}`,
    request: text,
    interpretation,
    steps: plan.map(stepFromPlan),
    status: "running",
    createdBy: user,
    createdAt: now(),
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    verification: {
      status: "pending",
      expected: "All planned steps complete and verify",
      actual: "Execution in progress",
      detail: "",
      checkedAt: null
    },
    result: null,
    awaitingStepId: null,
    error: null
  };
  await repo2.workflows.create(workflow);
  await recordAudit(repo2, {
    user,
    intent: text,
    actionId: "workflow",
    actionLabel: "Intent accepted",
    workflowId: workflow.id,
    result: "success",
    message: `Planned ${plan.length} steps with ${interpretation.source === "llm" ? "the LLM interpreter" : "the deterministic parser"}.`,
    verification: "not_run"
  });
  const executed = await run(workflow, repo2, {
    confirmDestructive: Boolean(input.confirmDestructive),
    simulateFailAt: input.simulateFailAt ?? null
  });
  return { workflow: executed, clarification: null };
}
async function retryWorkflow(workflow, repo2, user) {
  if (workflow.status === "running") throw conflict("This workflow is still running.");
  if (workflow.status === "awaiting_approval") throw conflict("Approve or cancel this workflow first.");
  if (workflow.status === "completed") throw conflict("Completed workflows do not need a retry.");
  if (workflow.status === "cancelled") throw conflict("Cancelled workflows cannot be retried.");
  for (const step2 of workflow.steps) {
    if (step2.status === "failed" || step2.status === "skipped" || step2.status === "awaiting_approval") {
      step2.status = "pending";
      step2.error = null;
      step2.startedAt = null;
      step2.finishedAt = null;
      step2.durationMs = null;
      step2.verification = null;
      step2.outputSummary = null;
      step2.result = null;
    }
  }
  workflow.status = "running";
  workflow.finishedAt = null;
  workflow.durationMs = null;
  workflow.awaitingStepId = null;
  workflow.verification = {
    status: "pending",
    expected: "All planned steps complete and verify",
    actual: "Retrying after a failure",
    detail: "",
    checkedAt: null
  };
  await save(workflow, repo2);
  await recordAudit(repo2, {
    user,
    intent: workflow.request,
    actionId: "retry",
    actionLabel: "Retry workflow",
    workflowId: workflow.id,
    result: "success",
    message: `Retrying ${workflow.steps.filter((step2) => step2.status === "pending").length} pending steps.`,
    verification: "not_run"
  });
  return run(workflow, repo2, { confirmDestructive: false, simulateFailAt: null });
}
async function cancelWorkflow(workflow, repo2, user) {
  if (workflow.status === "completed" || workflow.status === "cancelled") {
    throw conflict("This workflow is already finished.");
  }
  for (const step2 of workflow.steps) {
    if (step2.status === "pending" || step2.status === "awaiting_approval") step2.status = "skipped";
  }
  finish(workflow, "cancelled");
  workflow.awaitingStepId = null;
  workflow.verification = {
    status: "not_run",
    expected: "A completed workflow",
    actual: "Cancelled before completion",
    detail: "No further steps were executed.",
    checkedAt: now()
  };
  await save(workflow, repo2);
  await recordAudit(repo2, {
    user,
    intent: workflow.request,
    actionId: "cancel",
    actionLabel: "Cancel workflow",
    workflowId: workflow.id,
    result: "cancelled",
    message: "The workflow was cancelled before it completed.",
    verification: "not_run"
  });
  return workflow;
}

// server/repo/d1.ts
var SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, transaction_id TEXT, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS audit (id TEXT PRIMARY KEY, doc TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS permissions (id TEXT PRIMARY KEY, role TEXT NOT NULL, permission TEXT NOT NULL, allowed INTEGER NOT NULL, doc TEXT NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS permissions_role_key ON permissions (role, permission)",
  "CREATE INDEX IF NOT EXISTS users_email_idx ON users (email)",
  "CREATE INDEX IF NOT EXISTS payments_txn_idx ON payments (transaction_id)"
];
var parse = (row) => row ? JSON.parse(row.doc) : null;
var parseAll = (rows) => rows.map((row) => JSON.parse(row.doc));
var D1Repo = class {
  constructor(db) {
    this.db = db;
  }
  db;
  driver = "d1";
  detail = "Cloudflare D1 \xB7 SQLite document store";
  ready = null;
  async init() {
    const statements = SCHEMA.map((query) => this.db.prepare(query));
    for (const statement of statements) await statement.run();
  }
  async ensure() {
    if (!this.ready) this.ready = this.init();
    await this.ready;
  }
  async close() {
  }
  /**
   * Writes the demo workspace in batched statements. A Worker invocation has a
   * limited subrequest budget, so one row per round trip would risk leaving a
   * half-seeded database behind.
   */
  async batchSeed(payload) {
    await this.ensure();
    const statements = [];
    for (const user of payload.users) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO users (id, email, doc) VALUES (?, ?, ?)").bind(
          user.id,
          user.email.toLowerCase(),
          JSON.stringify(user)
        )
      );
    }
    for (const product of payload.products) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO products (id, doc) VALUES (?, ?)").bind(product.id, JSON.stringify(product))
      );
    }
    for (const payment2 of payload.payments) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO payments (id, transaction_id, doc) VALUES (?, ?, ?)").bind(payment2.id, payment2.transactionId, JSON.stringify(payment2))
      );
    }
    for (const permission of payload.permissions) {
      const id = `perm_${permission.role}_${permission.permission.replace(".", "_")}`;
      const doc = JSON.stringify({ id, ...permission });
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO permissions (id, role, permission, allowed, doc) VALUES (?, ?, ?, ?, ?)").bind(id, permission.role, permission.permission, permission.allowed ? 1 : 0, doc)
      );
    }
    for (const report of payload.reports) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO reports (id, doc) VALUES (?, ?)").bind(report.id, JSON.stringify(report))
      );
    }
    for (const workflow of payload.workflows) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO workflows (id, doc) VALUES (?, ?)").bind(workflow.id, JSON.stringify(workflow))
      );
    }
    for (const entry of payload.audit) {
      statements.push(
        this.db.prepare("INSERT OR REPLACE INTO audit (id, doc) VALUES (?, ?)").bind(entry.id, JSON.stringify(entry))
      );
    }
    const CHUNK = 40;
    for (let index = 0; index < statements.length; index += CHUNK) {
      await this.db.batch(statements.slice(index, index + CHUNK));
    }
  }
  async listDocs(table, direction) {
    await this.ensure();
    const { results } = await this.db.prepare(`SELECT doc FROM ${table} ORDER BY rowid ${direction}`).all();
    return results;
  }
  async findDoc(table, id) {
    await this.ensure();
    return this.db.prepare(`SELECT doc FROM ${table} WHERE id = ?`).bind(id).first();
  }
  async put(table, id, doc, extra = {}) {
    await this.ensure();
    const columns = ["id", ...Object.keys(extra)];
    const values = [id, ...Object.values(extra)];
    await this.db.prepare(
      `INSERT OR REPLACE INTO ${table} (${columns.join(", ")}, doc) VALUES (${columns.map(() => "?").join(", ")}, ?)`
    ).bind(...values, doc).run();
  }
  async patch(table, id, patchBody, extra) {
    await this.ensure();
    const row = await this.findDoc(table, id);
    if (!row) return null;
    const existing = JSON.parse(row.doc);
    const next = { ...existing, ...patchBody, id };
    const columns = extra ? ["doc", ...Object.keys(extra(next))] : ["doc"];
    const values = extra ? [JSON.stringify(next), ...Object.values(extra(next))] : [JSON.stringify(next)];
    await this.db.prepare(`UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(", ")} WHERE id = ?`).bind(...values, id).run();
    return next;
  }
  async countRows(table) {
    await this.ensure();
    const row = await this.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first();
    return Number(row?.count ?? 0);
  }
  users = {
    findByEmail: async (email) => {
      await this.ensure();
      const row = await this.db.prepare("SELECT doc FROM users WHERE email = ?").bind(email.toLowerCase()).first();
      return parse(row ?? null);
    },
    findById: async (id) => parse(await this.findDoc("users", id)),
    create: async (user) => {
      await this.put("users", user.id, JSON.stringify(user), { email: user.email.toLowerCase() });
      return user;
    },
    list: async () => parseAll(await this.listDocs("users", "ASC"))
  };
  products = {
    list: async () => parseAll(await this.listDocs("products", "ASC")),
    findById: async (id) => parse(await this.findDoc("products", id)),
    findByIds: async (ids) => {
      if (!ids.length) return [];
      await this.ensure();
      const placeholders = ids.map(() => "?").join(", ");
      const { results } = await this.db.prepare(`SELECT doc FROM products WHERE id IN (${placeholders}) ORDER BY rowid ASC`).bind(...ids).all();
      return parseAll(results);
    },
    create: async (product) => {
      await this.put("products", product.id, JSON.stringify(product));
      return product;
    },
    update: async (id, patchBody) => this.patch("products", id, patchBody),
    remove: async (id) => {
      await this.ensure();
      const result = await this.db.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
      return (result.meta?.changes ?? 0) > 0;
    }
  };
  payments = {
    list: async () => parseAll(await this.listDocs("payments", "ASC")),
    findById: async (id) => parse(await this.findDoc("payments", id)),
    findByTransactionId: async (transactionId) => {
      await this.ensure();
      const row = await this.db.prepare("SELECT doc FROM payments WHERE transaction_id = ?").bind(transactionId).first();
      return parse(row ?? null);
    },
    create: async (payment2) => {
      await this.put("payments", payment2.id, JSON.stringify(payment2), { transaction_id: payment2.transactionId });
      return payment2;
    },
    removeAll: async () => {
      await this.ensure();
      const before = await this.countRows("payments");
      await this.db.prepare("DELETE FROM payments").run();
      return before;
    }
  };
  reports = {
    list: async () => parseAll(await this.listDocs("reports", "DESC")),
    findById: async (id) => parse(await this.findDoc("reports", id)),
    create: async (report) => {
      await this.put("reports", report.id, JSON.stringify(report));
      return report;
    },
    update: async (id, patchBody) => this.patch("reports", id, patchBody)
  };
  workflows = {
    list: async () => parseAll(await this.listDocs("workflows", "DESC")),
    findById: async (id) => parse(await this.findDoc("workflows", id)),
    create: async (workflow) => {
      await this.put("workflows", workflow.id, JSON.stringify(workflow));
      return workflow;
    },
    update: async (id, patchBody) => this.patch("workflows", id, patchBody)
  };
  audit = {
    list: async () => parseAll(await this.listDocs("audit", "DESC")),
    create: async (entry) => {
      await this.put("audit", entry.id, JSON.stringify(entry));
      return entry;
    }
  };
  permissions = {
    list: async () => parseAll(await this.listDocs("permissions", "ASC")),
    find: async (role, permission) => {
      await this.ensure();
      const row = await this.db.prepare("SELECT doc FROM permissions WHERE role = ? AND permission = ?").bind(role, permission).first();
      return parse(row ?? null);
    },
    upsert: async (role, permission, allowed) => {
      const existing = await this.permissions.find(role, permission);
      if (existing) {
        const next = { ...existing, allowed };
        await this.put("permissions", next.id, JSON.stringify(next), {
          role,
          permission,
          allowed: allowed ? 1 : 0
        });
        return next;
      }
      const record = {
        id: `perm_${role}_${permission.replace(".", "_")}_${crypto.randomUUID().slice(0, 4)}`,
        role,
        permission,
        allowed
      };
      await this.put("permissions", record.id, JSON.stringify(record), {
        role,
        permission,
        allowed: allowed ? 1 : 0
      });
      return record;
    }
  };
  async counts() {
    return {
      users: await this.countRows("users"),
      products: await this.countRows("products"),
      payments: await this.countRows("payments"),
      workflows: await this.countRows("workflows")
    };
  }
};

// server/services/payments.ts
var METHODS = ["card", "upi", "netbanking", "wallet"];
var STATUSES = ["paid", "failed", "pending", "refunded"];
function str2(value) {
  return typeof value === "string" ? value.trim() : "";
}
function isoDay(value) {
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN((/* @__PURE__ */ new Date(`${day}T00:00:00.000Z`)).getTime()) ? day : null;
}
function newTransactionId() {
  return `TXN${Math.floor(1e6 + Math.random() * 9e6)}`;
}
async function createPayment(repo2, user, body) {
  const customerName = str2(body.customerName);
  if (customerName.length < 2) throw badRequest("A customer name is required.");
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) {
    throw badRequest("Amount must be a positive number.");
  }
  const method = str2(body.method) || "card";
  if (!METHODS.includes(method)) throw badRequest("Choose card, upi, netbanking or wallet.");
  const status = str2(body.status) || "paid";
  if (!STATUSES.includes(status)) throw badRequest("Choose paid, failed, pending or refunded.");
  const requestedId = str2(body.transactionId).toUpperCase();
  if (requestedId && !/^[A-Z0-9_-]{3,32}$/.test(requestedId)) {
    throw badRequest("A transaction id may use letters, digits, dash and underscore.");
  }
  const requestedDate = str2(body.createdAt) || str2(body.date);
  let createdAt = (/* @__PURE__ */ new Date()).toISOString();
  if (requestedDate) {
    const day = isoDay(requestedDate);
    if (!day) throw badRequest("Use a valid date (YYYY-MM-DD).");
    const parsed = new Date(requestedDate.length > 10 ? requestedDate : `${day}T09:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) throw badRequest("Use a valid date (YYYY-MM-DD).");
    createdAt = parsed.toISOString();
  }
  let transactionId = requestedId;
  if (transactionId) {
    const existing = await repo2.payments.findByTransactionId(transactionId);
    if (existing) throw conflict(`${transactionId} already exists in the ledger.`);
  } else {
    transactionId = newTransactionId();
    while (await repo2.payments.findByTransactionId(transactionId)) transactionId = newTransactionId();
  }
  const requestedProduct = str2(body.productName);
  let productId = null;
  let productName2 = requestedProduct || null;
  if (requestedProduct) {
    const products = await repo2.products.list();
    const needle = requestedProduct.toLowerCase();
    const match = products.find((product) => product.name.toLowerCase() === needle) ?? products.find((product) => product.name.toLowerCase().includes(needle));
    if (match) {
      productId = match.id;
      productName2 = match.name;
    }
  }
  const failureReason = status === "failed" ? str2(body.failureReason) || "The gateway declined the transaction without a detailed reason." : null;
  const gatewayResponse = str2(body.gatewayResponse) || JSON.stringify({ status, amt: Math.round(amount), cur: "INR", src: "manual-entry" });
  const payment2 = {
    id: generateId("pay"),
    transactionId,
    customerId: str2(body.customerId) || `cust_${transactionId.toLowerCase()}`,
    customerName,
    amount: Math.round(amount * 100) / 100,
    currency: "INR",
    method,
    status,
    gatewayResponse,
    failureReason,
    createdAt,
    productId,
    productName: productName2,
    assignedTo: str2(body.assignedTo) || (user.role === "employee" ? user.id : null)
  };
  await repo2.payments.create(payment2);
  const stored = await repo2.payments.findByTransactionId(payment2.transactionId);
  if (!stored || stored.amount !== payment2.amount || stored.status !== payment2.status) {
    throw new ApiError(500, "WRITE_FAILED", "The payment was written but could not be read back unchanged.");
  }
  await recordAudit(repo2, {
    user,
    intent: `Record payment ${payment2.transactionId}`,
    actionId: "record_payment",
    actionLabel: "Record payment",
    workflowId: null,
    params: { transactionId: payment2.transactionId, amount: payment2.amount, status: payment2.status },
    permission: { key: "payments.write", granted: true },
    result: "success",
    message: `Recorded ${payment2.transactionId} for ${payment2.customerName} and verified the stored transaction.`,
    verification: "passed"
  });
  return stored;
}

// server/services/summaries.ts
function toWorkflowSummary(workflow) {
  return {
    id: workflow.id,
    request: workflow.request,
    intent: workflow.interpretation.intent,
    status: workflow.status,
    createdBy: {
      name: workflow.createdBy.name,
      email: workflow.createdBy.email,
      role: workflow.createdBy.role
    },
    createdAt: workflow.createdAt,
    durationMs: workflow.durationMs,
    stepCount: workflow.steps.length,
    completedSteps: workflow.steps.filter((step2) => step2.status === "completed").length,
    verification: workflow.verification.status,
    error: workflow.error?.message ?? null
  };
}
function visibleWorkflows(workflows, user) {
  return user.role === "admin" || user.role === "manager" ? workflows : workflows.filter((workflow) => workflow.createdBy.id === user.id);
}
function visibleAudit(entries, user) {
  return user.role === "admin" ? entries : entries.filter((entry) => entry.userId === user.id);
}
function dayLabel(date) {
  return date.toISOString().slice(0, 10);
}
function buildOverview(workflows, audit2, repo2) {
  const ai = getAiConfig();
  const completed = workflows.filter((workflow) => workflow.status === "completed");
  const failed = workflows.filter((workflow) => workflow.status === "failed");
  const blocked = workflows.filter((workflow) => workflow.status === "blocked");
  const awaiting = workflows.filter((workflow) => workflow.status === "awaiting_approval");
  const durations = completed.map((workflow) => workflow.durationMs).filter((duration) => typeof duration === "number");
  const actions = completed.reduce(
    (sum, workflow) => sum + workflow.steps.filter((step2) => step2.kind === "action" && step2.status === "completed").length,
    0
  );
  const attempted = completed.length + failed.length;
  const today = /* @__PURE__ */ new Date();
  const activity = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (13 - index)));
    const key = dayLabel(date);
    const dayWorkflows = workflows.filter((workflow) => workflow.createdAt.slice(0, 10) === key);
    const dayAudit = audit2.filter((entry) => entry.timestamp.slice(0, 10) === key && entry.result === "success");
    return {
      label: date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
      workflows: dayWorkflows.length,
      actions: dayAudit.length
    };
  });
  const statuses = ["completed", "failed", "blocked", "awaiting_approval", "cancelled", "running"];
  const outcomes = statuses.map((status) => ({
    label: status === "awaiting_approval" ? "Awaiting approval" : status[0].toUpperCase() + status.slice(1),
    value: workflows.filter((workflow) => workflow.status === status).length
  })).filter((row) => row.value > 0);
  const recentAudit = [...audit2].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 6);
  return {
    stats: {
      workflows: workflows.length,
      completed: completed.length,
      failed: failed.length,
      blocked: blocked.length,
      awaitingApproval: awaiting.length,
      actions,
      attempted,
      successRate: attempted ? Math.round(completed.length / attempted * 100) : 0,
      avgDurationMs: durations.length ? Math.round(durations.reduce((sum, duration) => sum + duration, 0) / durations.length) : 0
    },
    activity,
    outcomes,
    recentWorkflows: workflows.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6).map(toWorkflowSummary),
    recentAudit,
    dataMode: repo2.driver,
    aiConfigured: ai.configured,
    aiProvider: ai.configured ? `${ai.provider} \xB7 ${ai.model}` : "Deterministic parser"
  };
}

// src/worker/api.ts
var WORKSPACE_USER_ID = "usr_admin";
var seeding = null;
function readyRepo(env2) {
  configureAi({
    openaiKey: env2.OPENAI_API_KEY ?? "",
    openaiBaseUrl: env2.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
    openaiModel: env2.OPENAI_MODEL ?? "gpt-4o-mini",
    geminiKey: env2.GEMINI_API_KEY ?? "",
    geminiModel: env2.GEMINI_MODEL ?? "gemini-2.5-flash"
  });
  const repo2 = new D1Repo(env2.DB);
  if (!seeding) {
    seeding = repo2.init().then(async () => {
      const counts = await repo2.counts();
      if (counts.users > 0) return;
      const payload = await buildSeedPayload({ hashPassword: async () => "no-login-required" });
      await repo2.batchSeed(payload);
      console.log(`[seed] ready: ${payload.users.length} users, ${payload.products.length} products, ${payload.payments.length} payments`);
    }).catch((error) => {
      seeding = null;
      throw error;
    });
  }
  return repo2;
}
async function defaultStore(c) {
  const repo2 = readyRepo(c.env);
  await seeding;
  return repo2;
}
function str3(value) {
  return typeof value === "string" ? value.trim() : "";
}
async function jsonBody(c) {
  const parsed = await c.req.json().catch(() => null);
  return parsed && typeof parsed === "object" ? parsed : {};
}
async function workspaceUser(repo2) {
  const record = await repo2.users.findById(WORKSPACE_USER_ID);
  if (!record) {
    throw new ApiError(503, "WORKSPACE_UNAVAILABLE", "The workspace owner is missing from the data store. Re-seed and try again.");
  }
  return { id: record.id, name: record.name, email: record.email, role: record.role };
}
async function guard(repo2, user, key) {
  const granted2 = await rolePermissions(repo2, user.role);
  if (has(granted2, key)) return;
  await recordAudit(repo2, {
    user,
    intent: `Permission check for ${key}`,
    actionId: key,
    actionLabel: "Permission check",
    workflowId: null,
    result: "denied",
    permission: { key, granted: false },
    message: `Blocked: ${key} is not granted to the ${user.role} role.`,
    verification: "failed",
    error: "PERMISSION_DENIED"
  });
  throw forbidden(`Your role does not include \u201C${key}\u201D. This attempt was recorded.`);
}
function productInput(body) {
  const input = {};
  const name = str3(body.name);
  const brand = str3(body.brand);
  const category = str3(body.category);
  const ram = str3(body.ram);
  const processor = str3(body.processor);
  const storage = str3(body.storage);
  const description = str3(body.description);
  const stockStatus = str3(body.stockStatus);
  const price = Number(body.price);
  if (name) input.name = name;
  if (brand) input.brand = brand;
  if (category) input.category = category;
  if (ram) input.ram = ram;
  if (processor) input.processor = processor;
  if (storage) input.storage = storage;
  if (description) input.description = description;
  if (["in_stock", "low_stock", "out_of_stock"].includes(stockStatus)) input.stockStatus = stockStatus;
  if (Number.isFinite(price) && price > 0) input.price = Math.round(price);
  return input;
}
async function findPayment(repo2, identifier) {
  return await repo2.payments.findById(identifier) ?? await repo2.payments.findByTransactionId(identifier.toUpperCase());
}
function canControl(workflow, user) {
  return workflow.createdBy.id === user.id || user.role === "admin";
}
function createApi(repoSource) {
  const store = repoSource ?? defaultStore;
  const app2 = new Hono();
  app2.onError((error, c) => {
    const { body, status } = jsonError(error);
    return c.json(body, status);
  });
  app2.notFound(
    (c) => c.json({ error: { code: "NOT_FOUND", message: "That API route does not exist." } }, 404)
  );
  app2.get("/api/auth/me", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    const body = { user, permissions: [...await rolePermissions(repo2, user.role)] };
    return c.json(body);
  });
  app2.get("/api/overview", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    const workflows = await repo2.workflows.list();
    const audit2 = await repo2.audit.list();
    return c.json(buildOverview(visibleWorkflows(workflows, user), visibleAudit(audit2, user), repo2));
  });
  app2.post("/api/intent/interpret", async (c) => {
    const repo2 = await store(c);
    await workspaceUser(repo2);
    const body = await jsonBody(c);
    const text = str3(body.text);
    if (text.length < 3) throw badRequest("Describe what you want to accomplish.");
    if (text.length > 2e3) throw badRequest("Keep the intent under 2,000 characters.");
    return c.json({ interpretation: await interpret(text, repo2) });
  });
  app2.post("/api/intent/plan", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    const body = await jsonBody(c);
    const text = str3(body.text);
    if (text.length < 3) throw badRequest("Describe what you want to accomplish.");
    const interpretation = await interpret(text, repo2);
    if (interpretation.requiresClarification) {
      const payload2 = {
        interpretation,
        steps: [],
        permissions: [],
        requiresClarification: true,
        clarificationQuestion: interpretation.clarificationQuestion,
        blocked: false,
        destructive: false
      };
      return c.json(payload2);
    }
    const steps = buildPlan(interpretation);
    const required = planPermissions(steps);
    const granted2 = await rolePermissions(repo2, user.role);
    const permissions = required.map((key) => ({ key, granted: has(granted2, key) }));
    const payload = {
      interpretation,
      steps: steps.map((step2) => ({
        id: step2.id,
        label: step2.label,
        description: step2.description,
        kind: step2.kind,
        actionId: step2.actionId,
        dependsOn: step2.dependsOn,
        permission: step2.permission,
        destructive: step2.destructive
      })),
      permissions,
      requiresClarification: false,
      clarificationQuestion: null,
      blocked: permissions.some((permission) => !permission.granted),
      destructive: isDestructive(steps)
    };
    return c.json(payload);
  });
  app2.post("/api/intent/execute", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    const body = await jsonBody(c);
    const workflowId = str3(body.workflowId);
    const text = str3(body.text);
    if (!workflowId && text.length < 3) throw badRequest("Describe what you want to accomplish.");
    const result = await executeIntent({
      text,
      user,
      repo: repo2,
      confirmDestructive: Boolean(body.confirmDestructive),
      simulateFailAt: str3(body.simulateFailAt) || null,
      workflowId: workflowId || null
    });
    return c.json(result);
  });
  app2.get("/api/products/compare", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.read");
    const ids = (c.req.query("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
    if (ids.length < 2) throw badRequest("Pick at least two products to compare.");
    const found = await repo2.products.findByIds(ids);
    const missing = ids.filter((id) => !found.some((product) => product.id === id));
    if (missing.length) throw notFound(`No catalog record for ${missing.join(", ")}.`);
    const products = ids.map((id) => found.find((product) => product.id === id));
    const rows = [
      { label: "Price", values: products.map((product) => `\u20B9${product.price.toLocaleString("en-IN")}`) },
      { label: "RAM", values: products.map((product) => product.ram) },
      { label: "Processor", values: products.map((product) => product.processor) },
      { label: "Storage", values: products.map((product) => product.storage) },
      { label: "Category", values: products.map((product) => product.category) },
      { label: "Stock", values: products.map((product) => product.stockStatus.replaceAll("_", " ")) }
    ];
    const cheapest = [...products].sort((a, b) => a.price - b.price)[0];
    return c.json({
      comparison: {
        products,
        rows,
        best: [
          {
            label: "Lowest price",
            productId: cheapest.id,
            productName: cheapest.name,
            value: `\u20B9${cheapest.price.toLocaleString("en-IN")}`
          }
        ]
      }
    });
  });
  app2.get("/api/products", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.read");
    const search = (c.req.query("search") ?? "").trim().toLowerCase();
    const category = (c.req.query("category") ?? "").trim().toLowerCase();
    const maxPrice = Number((c.req.query("maxPrice") ?? "").trim() || Number.NaN);
    const sort = (c.req.query("sort") ?? "").trim();
    let products = await repo2.products.list();
    if (search) {
      products = products.filter(
        (product) => [product.name, product.brand, product.category, product.processor, product.description].join(" ").toLowerCase().includes(search)
      );
    }
    if (category) products = products.filter((product) => product.category.toLowerCase() === category);
    if (Number.isFinite(maxPrice)) products = products.filter((product) => product.price <= maxPrice);
    if (sort === "price_asc") products.sort((a, b) => a.price - b.price);
    else if (sort === "price_desc") products.sort((a, b) => b.price - a.price);
    else if (sort === "name") products.sort((a, b) => a.name.localeCompare(b.name));
    else products.sort((a, b) => a.price - b.price);
    return c.json({ products });
  });
  app2.get("/api/products/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.read");
    const product = await repo2.products.findById(c.req.param("id"));
    if (!product) throw notFound("That product does not exist.");
    return c.json({ product });
  });
  app2.post("/api/products", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.write");
    const input = productInput(await jsonBody(c));
    if (!input.name || !input.brand || !input.category || !input.price || !input.stockStatus) {
      throw badRequest("Name, brand, category, price and stock status are required.");
    }
    const timestamp = (/* @__PURE__ */ new Date()).toISOString();
    const product = {
      id: generateId("prd"),
      name: input.name,
      brand: input.brand,
      category: input.category,
      price: input.price,
      ram: input.ram ?? "16GB",
      processor: input.processor ?? "Not specified",
      storage: input.storage ?? "512GB SSD",
      description: input.description ?? "",
      stockStatus: input.stockStatus,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    await repo2.products.create(product);
    const stored = await repo2.products.findById(product.id);
    if (!stored) throw new ApiError(500, "WRITE_FAILED", "The product was written but could not be read back.");
    await recordAudit(repo2, {
      user,
      intent: `Create product ${product.name}`,
      actionId: "create_product",
      actionLabel: "Create product",
      workflowId: null,
      result: "success",
      permission: { key: "products.write", granted: true },
      message: `Created ${product.name} and verified the stored record.`,
      verification: "passed"
    });
    return c.json({ product: stored }, 201);
  });
  app2.put("/api/products/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.write");
    const productId = c.req.param("id");
    const existing = await repo2.products.findById(productId);
    if (!existing) throw notFound("That product does not exist.");
    const input = productInput(await jsonBody(c));
    if (!Object.keys(input).length) throw badRequest("Send at least one product field to update.");
    const updated = await repo2.products.update(productId, { ...input, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    const stored = await repo2.products.findById(productId);
    const verified = Object.entries(input).every(
      ([key, value]) => stored?.[key] === value
    );
    if (!verified) throw new ApiError(500, "VERIFICATION_FAILED", "The stored product did not match the update.");
    await recordAudit(repo2, {
      user,
      intent: `Update product ${existing.name}`,
      actionId: "update_product",
      actionLabel: "Update product",
      workflowId: null,
      result: "success",
      permission: { key: "products.write", granted: true },
      message: `Updated ${existing.name}; fields verified after write.`,
      verification: "passed"
    });
    return c.json({ product: stored ?? updated });
  });
  app2.delete("/api/products/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "products.delete");
    const productId = c.req.param("id");
    const existing = await repo2.products.findById(productId);
    if (!existing) throw notFound("That product does not exist.");
    await repo2.products.remove(productId);
    const stored = await repo2.products.findById(productId);
    if (stored) throw new ApiError(500, "VERIFICATION_FAILED", "The product is still readable after deletion.");
    await recordAudit(repo2, {
      user,
      intent: `Delete product ${existing.name}`,
      actionId: "delete_product",
      actionLabel: "Delete product",
      workflowId: null,
      result: "success",
      permission: { key: "products.delete", granted: true },
      message: `Deleted ${existing.name}; the record is gone.`,
      verification: "passed"
    });
    return c.json({ deleted: true });
  });
  app2.get("/api/payments", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "payments.read");
    const status = (c.req.query("status") ?? "").trim();
    const search = (c.req.query("search") ?? "").trim().toLowerCase();
    const from = (c.req.query("from") ?? "").trim();
    const to = (c.req.query("to") ?? "").trim();
    if (from && !isValidDate(from)) throw badRequest("\u201Cfrom\u201D must be YYYY-MM-DD.");
    if (to && !isValidDate(to)) throw badRequest("\u201Cto\u201D must be YYYY-MM-DD.");
    let payments = await repo2.payments.list();
    if (user.role === "employee") payments = payments.filter((payment2) => payment2.assignedTo === user.id);
    payments = payments.filter((payment2) => {
      const day = payment2.createdAt.slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (status && payment2.status !== status) return false;
      if (search) {
        const haystack = [
          payment2.transactionId,
          payment2.customerName,
          payment2.customerId,
          payment2.method,
          payment2.productName ?? "",
          payment2.gatewayResponse,
          payment2.failureReason ?? ""
        ].join(" ").toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
    payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const scopedNote = user.role === "employee" ? "Showing only transactions assigned to you." : null;
    return c.json({ payments, scopedNote });
  });
  app2.post("/api/payments", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "payments.write");
    const payment2 = await createPayment(repo2, user, await jsonBody(c));
    return c.json({ payment: payment2 }, 201);
  });
  app2.get("/api/payments/:id/investigate", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "payments.investigate");
    const payment2 = await findPayment(repo2, c.req.param("id"));
    if (!payment2) throw notFound("That transaction does not exist.");
    if (user.role === "employee" && payment2.assignedTo !== user.id) {
      throw forbidden("This transaction is outside the records assigned to you.");
    }
    const available = payment2.status === "failed" && Boolean(payment2.failureReason);
    const reasons = payment2.failureReason ? payment2.failureReason.split(";").map((reason) => reason.trim()) : [];
    const explanation = payment2.status !== "failed" ? `${payment2.transactionId} is ${payment2.status}; the stored record contains no failure to explain.` : payment2.failureReason ? `${payment2.transactionId} failed because the gateway reported: ${payment2.failureReason}. Customer ${payment2.customerName}, \u20B9${payment2.amount.toLocaleString("en-IN")} via ${payment2.method} on ${formatDate(payment2.createdAt)}.` : `${payment2.transactionId} is marked failed, but no failure reason or gateway message was stored for it.`;
    await recordAudit(repo2, {
      user,
      intent: `Investigate ${payment2.transactionId}`,
      actionId: "investigate_payment_failure",
      actionLabel: "Investigate payment failure",
      workflowId: null,
      params: { transactionId: payment2.transactionId },
      permission: { key: "payments.investigate", granted: true },
      result: "success",
      message: explanation,
      verification: "passed"
    });
    return c.json({
      payment: payment2,
      analysis: {
        transactionId: payment2.transactionId,
        available,
        reasons,
        explanation,
        gatewayResponse: payment2.gatewayResponse,
        status: payment2.status
      }
    });
  });
  app2.get("/api/payments/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "payments.read");
    const payment2 = await findPayment(repo2, c.req.param("id"));
    if (!payment2) throw notFound("That transaction does not exist.");
    if (user.role === "employee" && payment2.assignedTo !== user.id) {
      throw forbidden("This transaction is outside the records assigned to you.");
    }
    return c.json({ payment: payment2 });
  });
  app2.get("/api/reports", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "reports.read");
    const reports = await repo2.reports.list();
    reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return c.json({ reports });
  });
  app2.post("/api/reports/generate", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "reports.generate");
    const body = await jsonBody(c);
    const type = str3(body.type);
    const start = str3(body.start);
    const end = str3(body.end);
    if (!["sales", "payments", "products"].includes(type)) throw badRequest("Choose sales, payments or products.");
    if (!isValidDate(start) || !isValidDate(end)) throw badRequest("Choose a valid start and end date.");
    if (start > end) throw badRequest("The start date must be before the end date.");
    let payments = await repo2.payments.list();
    if (user.role === "employee") payments = payments.filter((payment2) => payment2.assignedTo === user.id);
    const products = await repo2.products.list();
    const computed = type === "sales" ? computeSalesReport(payments, products, start, end) : type === "payments" ? computePaymentReport(payments, start, end) : computeProductReport(payments, products, start, end);
    const report = {
      id: generateId("rpt"),
      type,
      title: computed.title,
      range: { start, end },
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      workflowId: null,
      summary: computed.summary,
      chart: computed.chart,
      table: computed.table,
      exports: []
    };
    await repo2.reports.create(report);
    const stored = await repo2.reports.findById(report.id);
    const verified = Boolean(stored) && stored?.summary[0]?.value === computed.summary[0]?.value;
    if (!verified) throw new ApiError(500, "VERIFICATION_FAILED", "The report was saved but its totals did not verify.");
    await recordAudit(repo2, {
      user,
      intent: `Generate ${type} report ${start} to ${end}`,
      actionId: `generate_${type === "products" ? "product" : type}_report`,
      actionLabel: `Generate ${type} report`,
      workflowId: null,
      params: { from: start, to: end },
      permission: { key: "reports.generate", granted: true },
      result: "success",
      message: `Generated ${report.title} and verified its totals.`,
      verification: "passed"
    });
    return c.json({ report: stored }, 201);
  });
  app2.get("/api/reports/:id/export", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "reports.export");
    const report = await repo2.reports.findById(c.req.param("id"));
    if (!report) throw notFound("That report does not exist.");
    const format = (c.req.query("format") ?? "csv").trim() || "csv";
    if (format !== "csv" && format !== "pdf") throw badRequest("Choose csv or pdf.");
    const csv = format === "csv" ? reportToCsv(report) : null;
    const pdfBytes = format === "csv" ? null : reportToPdf(report);
    const bytes = csv !== null ? new TextEncoder().encode(csv).byteLength : pdfBytes?.byteLength ?? 0;
    const fileName = `${report.type}-report-${report.range.start}-to-${report.range.end}.${format}`;
    const now2 = (/* @__PURE__ */ new Date()).toISOString();
    await repo2.reports.update(report.id, {
      exports: [...report.exports, { format, createdAt: now2, bytes, fileName }]
    });
    const stored = await repo2.reports.findById(report.id);
    const entry = stored?.exports.find((candidate) => candidate.format === format && candidate.bytes === bytes);
    if (!entry) throw new ApiError(500, "VERIFICATION_FAILED", "The export was not recorded on the report.");
    await recordAudit(repo2, {
      user,
      intent: `Export report ${report.id} as ${format.toUpperCase()}`,
      actionId: "export_report",
      actionLabel: "Export report",
      workflowId: report.workflowId,
      params: { reportId: report.id, format },
      permission: { key: "reports.export", granted: true },
      result: "success",
      message: `Exported ${report.title} as ${format.toUpperCase()} (${bytes} bytes) and verified the entry.`,
      verification: "passed"
    });
    const headers = {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`
    };
    if (csv !== null) return c.body(csv, 200, headers);
    return c.body(pdfBytes?.buffer, 200, headers);
  });
  app2.get("/api/reports/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "reports.read");
    const report = await repo2.reports.findById(c.req.param("id"));
    if (!report) throw notFound("That report does not exist.");
    return c.json({ report });
  });
  async function loadWorkflow(c, repo2, user) {
    const workflow = await repo2.workflows.findById(c.req.param("id") ?? "");
    if (!workflow) throw notFound("That workflow does not exist.");
    if (!visibleWorkflows([workflow], user).length) throw forbidden("This workflow belongs to another user.");
    return workflow;
  }
  app2.get("/api/workflows", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "workflows.read");
    const status = (c.req.query("status") ?? "").trim();
    const search = (c.req.query("search") ?? "").trim().toLowerCase();
    let workflows = visibleWorkflows(await repo2.workflows.list(), user);
    if (status) workflows = workflows.filter((workflow) => workflow.status === status);
    if (search) {
      workflows = workflows.filter(
        (workflow) => [workflow.request, workflow.interpretation.intent, workflow.id, workflow.createdBy.name].join(" ").toLowerCase().includes(search)
      );
    }
    workflows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return c.json({ workflows: workflows.map(toWorkflowSummary) });
  });
  app2.get("/api/workflows/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "workflows.read");
    return c.json({ workflow: await loadWorkflow(c, repo2, user) });
  });
  app2.post("/api/workflows/:id/retry", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "workflows.read");
    const workflow = await loadWorkflow(c, repo2, user);
    if (!canControl(workflow, user)) throw forbidden("Only the owner or an admin can retry this workflow.");
    return c.json({ workflow: await retryWorkflow(workflow, repo2, user) });
  });
  app2.post("/api/workflows/:id/cancel", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "workflows.read");
    const workflow = await loadWorkflow(c, repo2, user);
    if (!canControl(workflow, user)) throw forbidden("Only the owner or an admin can cancel this workflow.");
    return c.json({ workflow: await cancelWorkflow(workflow, repo2, user) });
  });
  app2.post("/api/workflows/:id/approve", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "workflows.read");
    const workflow = await loadWorkflow(c, repo2, user);
    if (!canControl(workflow, user)) throw forbidden("Only the owner or an admin can approve this workflow.");
    if (workflow.status !== "awaiting_approval") throw conflict("This workflow is not waiting for approval.");
    const result = await executeIntent({
      text: workflow.request,
      user,
      repo: repo2,
      workflowId: workflow.id,
      confirmDestructive: true
    });
    return c.json(result);
  });
  app2.get("/api/audit-logs", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "audit.read");
    const search = (c.req.query("search") ?? "").trim().toLowerCase();
    const result = (c.req.query("result") ?? "").trim();
    const from = (c.req.query("from") ?? "").trim();
    const to = (c.req.query("to") ?? "").trim();
    let entries = visibleAudit(await repo2.audit.list(), user);
    if (result) entries = entries.filter((entry) => entry.result === result);
    if (from) entries = entries.filter((entry) => entry.timestamp.slice(0, 10) >= from);
    if (to) entries = entries.filter((entry) => entry.timestamp.slice(0, 10) <= to);
    if (search) {
      entries = entries.filter(
        (entry) => [entry.intent, entry.actionLabel, entry.userEmail, entry.message, entry.actionId ?? ""].join(" ").toLowerCase().includes(search)
      );
    }
    entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return c.json({ entries });
  });
  app2.get("/api/permissions", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "permissions.manage");
    return c.json({ matrix: await permissionMatrix(repo2) });
  });
  app2.put("/api/permissions/:id", async (c) => {
    const repo2 = await store(c);
    const user = await workspaceUser(repo2);
    await guard(repo2, user, "permissions.manage");
    const body = await jsonBody(c);
    const role = str3(body.role);
    const allowed = body.allowed;
    if (!["admin", "manager", "employee"].includes(role)) throw badRequest("Choose a valid role.");
    if (typeof allowed !== "boolean") throw badRequest("\u201Callowed\u201D must be true or false.");
    const id = (c.req.param("id") ?? "").replace(/^perm_/, "");
    const definition = PERMISSIONS.find((permission) => permission.key.replace(".", "_") === id);
    if (!definition) throw notFound("That permission does not exist.");
    if (role === "admin" && definition.key === "permissions.manage" && !allowed) {
      throw conflict("Administrators must retain permissions.manage so someone can manage the matrix.");
    }
    const record = await repo2.permissions.upsert(role, definition.key, allowed);
    const stored = await repo2.permissions.find(role, definition.key);
    if (!stored || stored.allowed !== allowed) {
      throw new ApiError(500, "VERIFICATION_FAILED", "The permission change did not persist.");
    }
    await recordAudit(repo2, {
      user,
      intent: `Set ${definition.key} for ${role} to ${allowed}`,
      actionId: "permissions.manage",
      actionLabel: "Change permission",
      workflowId: null,
      params: { role, permission: definition.key, allowed },
      permission: { key: "permissions.manage", granted: true },
      result: "success",
      message: `${definition.label} is now ${allowed ? "allowed" : "blocked"} for ${role}.`,
      verification: "passed"
    });
    return c.json({ permission: record });
  });
  app2.get("/api/settings/status", async (c) => {
    const repo2 = await store(c);
    await workspaceUser(repo2);
    const ai = getAiConfig();
    const body = {
      ai: {
        configured: ai.configured,
        provider: ai.provider === "none" ? "Deterministic parser" : ai.provider,
        model: ai.model
      },
      database: { driver: repo2.driver, connected: true, detail: repo2.detail }
    };
    return c.json(body);
  });
  app2.get("/api/health", async (c) => {
    const repo2 = await store(c);
    return c.json({ ok: true, dataMode: repo2.driver });
  });
  return app2;
}
function jsonError(error) {
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message, details: error.details } }
    };
  }
  console.error("[api] unhandled error", error);
  return {
    status: 500,
    body: {
      error: { code: "INTERNAL_ERROR", message: "The server hit an unexpected error. Nothing was reported as successful." }
    }
  };
}

// server/vercel-entry.ts
var opening = null;
function repo() {
  if (!opening) {
    opening = openRepo().catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}
var app = createApi(() => repo());
var bindings = {};
var vercel_entry_default = {
  fetch: (request) => app.fetch(request, bindings)
};
export {
  vercel_entry_default as default
};
