# WebIntentOS — Intent-Based Web Navigation

> Don't make users navigate applications. Let applications navigate themselves based on user intent.

**Live app:** https://webintentos-dun.vercel.app

Hosted on Vercel — static SPA plus one Node function for `/api` — so there is no local setup needed.

WebIntentOS is not a chatbot overlay. It is an execution layer: a plain-language goal is
interpreted into a structured intent, planned into the shortest valid dependency-aware
workflow, validated against a **server-side permission matrix**, executed through a
**registered action registry** against real MongoDB records, verified by re-reading the
affected state, and written to an **append-only audit trail**.

---

## 1. What runs where

| Layer | Technology | Location |
|---|---|---|
| UI | React 19, Vite, TypeScript, Tailwind CSS v4, React Router, React Flow, Recharts, Lucide, Motion | `src/` |
| API | Node.js, Express 5, RBAC middleware, open local workspace | `server/` |
| Data | MongoDB + Mongoose (file-backed repository fallback when no URI) | `server/repo/` |
| Interpretation | OpenAI-compatible / Gemini LLM with strict JSON, plus a deterministic local parser | `server/engine/intent.ts` |
| Execution | Action registry, planner, executor, verification engine | `server/engine/` |
| Deployment | Vercel: static SPA from `dist/` plus one Node function for the API (`vercel.json`, `api/`) — the live app | `server/vercel-entry.ts`, `vite.vercel.config.ts` |
| Deployment | Cloudflare Worker serving the API and the built SPA, D1 for storage (`wrangler.jsonc` / `deploy.json`) | `src/worker/`, `dist/` |

The browser only talks to `/api`. During development, **Vite proxies `/api` to the
Express server** on `127.0.0.1:8788`, so the whole stack runs behind one preview URL.

---

## 2. Run it

```sh
bun install
cp .env.example .env          # optional: MongoDB and LLM keys
bun run server                # Express API on http://127.0.0.1:8788
bun run dev                   # Vite UI, proxies /api to the API
```

Open the dev server (default `http://localhost:5327`, or the port the app assigned).
There is **no sign-in**: the workspace opens directly as its owner (Administrator).
Every API request is resolved server-side to the seeded `usr_admin` identity, so the
permission engine, audit attribution and ownership checks still run against real records.
Access control is enforced in the backend middleware rather than a login screen.

Other scripts:

```sh
bun run typecheck   # client + server TypeScript projects
bun run build       # static client + Worker bundle into dist/
```

### Deploy (Vercel)

Pushes to `main` deploy to the Vercel project `webintentos`, which runs
`npm run build:vercel`: the static SPA build in `dist/` plus the bundled API
function. Locally:

```sh
bun install
bun run build:vercel     # static SPA in dist/ + bundled function in api/index.js
```

Vercel discovers functions from the repository tree rather than from build output,
so the generated `api/index.js` is committed. It is rebuilt from
`server/vercel-entry.ts` on every build, which bundles the shared engine (Vercel
transpiles files individually and cannot resolve the codebase's extensionless
imports under Node's ESM loader). `vercel.json` rewrites `/api/*` to that function
and the client routes to `index.html`.

On Vercel the data driver is the file store in `/tmp` — the only writable path on a
serverless instance — so demo data is reseeded when an instance is recycled. Set
`MONGODB_URI` in the Vercel project's environment variables to use MongoDB instead;
`GET /api/health` reports the active driver.

### Deploy (Cloudflare Workers + D1)

```sh
bun run build
./node_modules/.bin/wrangler deploy
```

The Worker in `src/worker/index.ts` serves `/api` itself and falls back to `dist/client`
for the SPA, so one deployment hosts the whole app. Tables are created and seeded on the
first request; data lives in the `DB` D1 binding declared in `wrangler.jsonc`.

### Data drivers

- With `MONGODB_URI` set and reachable, all collections are stored in MongoDB through Mongoose.
- Without it (or if the connection fails), the same repository interface persists to
  `server/.data/db.json`. This fallback is clearly labelled **file** in Settings, the
  Overview system strip, `/api/health` and `/api/settings/status`. It is never presented
  as MongoDB.

### LLM keys

Set `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL`, `OPENAI_MODEL`) or
`GEMINI_API_KEY`. The LLM only returns structured intent JSON, validated against the
action registry. It has no database access and never decides permissions. Without a key,
the deterministic parser handles the intents below and the UI labels the source.

---

## 3. The pipeline

```
natural language
  → interpret        (LLM or deterministic parser)
  → validate         (registry actions only, missing identifiers trigger clarification)
  → plan             (shortest dependency-aware DAG)
  → authorize        (server permission matrix + resource-level payment scope)
  → execute          (registered action handlers against the database)
  → verify           (re-read affected records and compare expected vs actual)
  → audit            (append-only event history)
```

Nothing is marked successful merely because a request returned HTTP 200. An action step
completes only when its **verification passes**. Failed verification fails the workflow.

### Supported intents (deterministic fallback)

| Request example | Intent |
|---|---|
| “Find all failed payments from November” | `list_payments` → fetch + filter |
| “Find failed payments from November and generate a report” | `generate_payment_report` |
| “Find why transaction TXN1024 failed” | `investigate_payment_failure` |
| “Compare the Dell XPS 14 and MacBook Air M3 on price, RAM and processor” | `compare_products` |
| “Compare these products” | clarification — asks which products |
| “Show products below ₹50,000” | `filter_products` |
| “Generate last month's sales report” | `generate_sales_report` |
| “Generate a report of the top-performing products” | `generate_product_report` |
| “Export the sales report as PDF” | generator + `export_report` |
| “Delete all payment records” | `delete_payments` (destructive, admin-only) |

Dates are resolved against the real clock: “last month” is the previous calendar month,
a bare month is its most recent occurrence.

---

## 4. Action registry

Actions are predefined; the LLM can only pick from this catalog. Each action declares
its permission, validation, handler and verification.

| Action | Permission | Destructive | What it really does |
|---|---|---|---|
| `fetch_products` | `products.read` | no | Reads the catalog |
| `fetch_payments` | `payments.read` | no | Reads transactions in a date range (employees: assigned only) |
| `filter_payments` | `payments.read` | no | Filters fetched transactions by status/search |
| `search_products` | `products.read` | no | Searches name/brand/category/processor |
| `filter_products` | `products.read` | no | Filters by price, brand, category, sort |
| `compare_products` | `products.read` | no | Builds a spec comparison from real records |
| `investigate_payment_failure` | `payments.investigate` | no | Explains a failure from stored gateway fields only |
| `generate_sales_report` | `reports.generate` | no | Aggregates paid payments into a persisted report |
| `generate_payment_report` | `reports.generate` | no | Aggregates statuses and failures |
| `generate_product_report` | `reports.generate` | no | Ranks products by attributed revenue |
| `export_report` | `reports.export` | no | Writes a real CSV or PDF export and records it |
| `update_product` | `products.write` | no | Updates price/stock and re-reads the record |
| `delete_product` | `products.delete` | **yes** | Removes a product and verifies it is gone |
| `delete_payments` | `payments.delete` | **yes** | Erases payments and verifies the collection is empty |

The workflow graph also contains `permission`, `verify` and `audit` nodes. Execution is
aware of dependencies: `fetch_payments` and `fetch_products` run in parallel, and
downstream steps wait for both.

---

## 5. Permissions (RBAC)

The matrix is stored in the database and enforced by server middleware **and** inside the
executor before every action. Frontend role checks are only a convenience.

| Permission | Admin | Manager | Employee |
|---|---|---|---|
| `products.read` | ✓ | ✓ | ✓ |
| `products.write` | ✓ | ✓ | — |
| `products.delete` | ✓ | — | — |
| `payments.read` | ✓ | ✓ | ✓ (assigned only) |
| `payments.write` | ✓ | ✓ | — |
| `payments.investigate` | ✓ | ✓ | — |
| `payments.delete` | ✓ | — | — |
| `reports.read` / `reports.generate` / `reports.export` | ✓ | ✓ | ✓ |
| `workflows.read` | ✓ | ✓ | ✓ (own only) |
| `audit.read` | ✓ | — | — |
| `permissions.manage` | ✓ | — | — |

Resource-level scope is enforced too: employees see and investigate only payments whose
`assignedTo` is their user id, and read only their own workflows.

**Destructive actions** pause with status `awaiting_approval` until the requester (or an
admin) explicitly approves. The approval re-checks the current matrix; confirmation can
never override a missing permission. Denied attempts are recorded in the audit log.

---

## 6. Verification & recovery

- Every action handler returns expected vs actual state and a pass/fail verdict.
- Report generation re-reads the saved report and compares totals.
- Updates re-read the record and compare each changed field.
- Deletes re-read and confirm the record is gone.
- Exports re-read the report's export history and check the entry and byte count.
- The `verify` node independently checks every action's verification before completion.

Failure handling includes:

- **Clarification** — missing products, transaction id or report type stops before any execution.
- **Permission denial** — workflow `blocked`, dependent steps skipped, audit entry written.
- **Upstream/API failure** — simulate one with the **Simulate failure** toggle in the Intent
  Workspace (or `simulateFailAt` in `POST /api/intent/execute`). The step fails explicitly,
  nothing is reported as complete, and **Retry** runs the failed step and its dependents
  again without the simulated failure.
- **Retry limits** — retries are manual and re-run only failed/skipped steps; completed
  steps are not repeated. Irreversible actions still require confirmation.
- **Cancellation** — paused or failed workflows can be cancelled; pending steps are skipped
  and the cancellation is audited.

---

## 7. API

All routes are JSON under `/api`. The workspace has no login, so every request runs as
the local owner; no token or header is required. Errors use
`{ "error": { "code": string, "message": string, "details"?: unknown } }`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/auth/me` | Workspace owner and granted permissions |
| GET | `/api/overview` | Dashboard stats, activity, outcomes, recent events |
| POST | `/api/intent/interpret` | Natural language → structured intent |
| POST | `/api/intent/plan` | Intent → plan preview + permission checklist (no writes) |
| POST | `/api/intent/execute` | Plan + execute, verify and audit |
| GET | `/api/workflows` | Execution history (filtered by role) |
| GET | `/api/workflows/:id` | Workflow detail with steps, results and verification |
| POST | `/api/workflows/:id/retry` | Re-run failed/skipped steps |
| POST | `/api/workflows/:id/cancel` | Cancel a paused/failed workflow |
| POST | `/api/workflows/:id/approve` | Approve a paused destructive step and resume |
| GET | `/api/products` | Search/filter/sort the catalog |
| GET | `/api/products/compare?ids=` | Comparison for selected ids |
| GET | `/api/products/:id` | Product detail |
| POST / PUT / DELETE | `/api/products[/:id]` | Create/update/delete (permission-gated) |
| GET | `/api/payments` | Ledger with status/search/date filters |
| POST | `/api/payments` | Record a transaction (Add payment form or a CSV import row) |
| GET | `/api/payments/:id` | Payment by id or transaction id |
| GET | `/api/payments/:id/investigate` | Stored failure analysis |
| GET | `/api/reports` | Generated reports |
| POST | `/api/reports/generate` | Aggregate a sales/payment/product report |
| GET | `/api/reports/:id` | Report detail |
| GET | `/api/reports/:id/export?format=csv\|pdf` | Download and record an export |
| GET | `/api/audit-logs` | Append-only audit trail (admin) |
| GET | `/api/permissions` | Role permission matrix (admin) |
| PUT | `/api/permissions/:id` | Change a role permission (admin) |
| GET | `/api/settings/status` | AI provider and active data driver |
| GET | `/api/health` | Readiness + active data driver |

Example:

```sh
curl -s -X POST http://127.0.0.1:8788/api/intent/execute \
  -H 'content-type: application/json' \
  -d '{"text":"Find all failed payments from November and generate a report"}'
```

---

## 8. Demo scenarios

1. **Product comparison** — as any role, open the workspace and ask
   “Compare the Dell XPS 14 and MacBook Air M3 on price, RAM, processor and storage”.
   Inspect the graph, permission checklist, real comparison table and audit entry.
2. **Payment investigation** — “Find why transaction TXN1024 failed.” The answer comes
   only from the stored `failureReason`/gateway response. The API still enforces
   record-scope rules independently of what the interface displays.
3. **Report generation** — “Generate a sales report for November.” The workflow fetches
   data, aggregates it, persists the report, verifies it and offers CSV/PDF export.
4. **Destructive action** — delete a product. The UI asks for explicit confirmation,
   the backend re-checks `products.delete`, removes the record, reads it back to verify
   it is gone and writes the result to Audit Logs. The permission matrix stays server-side;
   it is read through `GET /api/permissions` and the UI ships no editing screen for it.
5. **API failure** — arm “Simulate failure” at `fetch_payments` and run a payment query.
   The step fails with a retryable timeout. Press **Retry failed step**: the same
   workflow recovers and completes.
6. **Ambiguous intent** — “Compare these products.” A clarification question appears
   and no workflow is executed until product names are provided.

---

## 9. Data model

`User`, `Product`, `Payment`, `Report`, `Workflow`, `AuditEntry`, `Permission` —
all Mongoose models in `server/repo/mongo.ts`, with matching TypeScript contracts in
`shared/types.ts`. Seed data lives in `server/seed-data.ts` (12 laptops, 31 payments,
3 historical workflows, 7 audit events, 2 reports).

Reports store their computed summary, chart series, table and export history, so old
reports stay readable even as the underlying records change.

---

## 10. Project layout

```
server/            Express API, workspace identity, RBAC, action registry, planner, executor
  engine/          intent.ts · actions.ts · planner.ts · execute.ts
  reports/         aggregation + CSV/PDF writers
  repo/            MongoRepo + FileRepo behind one interface
  services/        permissions, audit, summaries
shared/            types and permission catalog used by both sides
src/               React UI (pages, components, API client, auth/theme/toast)
src/worker/        static-asset Worker shell for Sites deployment
scripts/           postbuild cleanup
```

## 11. Notes & limitations

- **LLM optional:** without a key the app is fully functional through the deterministic
  parser; the UI never claims an LLM was used.
- **Verification is real:** it re-reads the database. It does not trust the prior action.
- **Two runtimes, one engine:** the same planning/execution/verification code runs behind
  Express (Node, file or Mongo storage) and behind the Worker (`src/worker/api.ts`, D1
  storage). `GET /api/health` reports which driver is active (`file`, `mongo` or `d1`).
- **Hosted deployment:** the live app runs on Vercel, where `api/index.js` serves `/api`
  and `dist/` serves the SPA. The Cloudflare build is still supported:
  `src/worker/index.ts` routes `/api` to the Hono API and everything else to the built
  SPA in `dist/client`, with the `DB` D1 binding seeded on first request.
- **No arbitrary execution:** the LLM cannot produce SQL, JavaScript or shell. Only the
  registry runs.
- **Audit logs are append-only from the app:** there is no update/delete endpoint.
