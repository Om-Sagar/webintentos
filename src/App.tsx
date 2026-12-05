import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { Loader2, ShieldX } from 'lucide-react'

import { AppShell } from './components/AppShell'
import { Button, Card } from './components/ui'
import { AuthProvider, useAuth } from './lib/auth'
import { ThemeProvider } from './lib/theme'
import { ToastProvider } from './lib/toast'
import { AuditPage } from './pages/AuditPage'
import { IntentPage } from './pages/IntentPage'
import { OverviewPage } from './pages/OverviewPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { PermissionsPage } from './pages/PermissionsPage'
import { ProductsPage } from './pages/ProductsPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { WorkflowDetailPage } from './pages/WorkflowDetailPage'
import { WorkflowsPage } from './pages/WorkflowsPage'

function WorkspaceGate() {
  const { user, loading, error, refresh } = useAuth()

  if (loading && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2.5 text-[13px] text-muted">
          <Loader2 size={16} className="animate-spin text-accent" />
          Opening the workspace…
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <Card className="max-w-md p-6 text-center">
          <span className="mx-auto flex size-11 items-center justify-center rounded-xl border border-bad/25 bg-bad-soft text-bad">
            <ShieldX size={20} />
          </span>
          <h1 className="mt-3 font-display text-[24px] text-ink">The workspace API is offline</h1>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
            {error ?? 'Start the Express API and try again.'} The interface loads only after the backend answers, so
            nothing here is a fabricated shell.
          </p>
          <div className="mt-4 flex justify-center">
            <Button size="sm" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  return <Outlet />
}

function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Card className="max-w-md p-6 text-center">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">404</p>
        <h1 className="mt-2 font-display text-[26px] text-ink">This page does not exist</h1>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">The workspace is still one intent away.</p>
        <Link to="/" className="mt-4 inline-block">
          <Button size="sm">Back to overview</Button>
        </Link>
      </Card>
    </div>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route element={<WorkspaceGate />}>
                <Route path="/" element={<AppShell />}>
                  <Route index element={<OverviewPage />} />
                  <Route path="intent" element={<IntentPage />} />
                  <Route path="products" element={<ProductsPage />} />
                  <Route path="payments" element={<PaymentsPage />} />
                  <Route path="reports" element={<ReportsPage />} />
                  <Route path="workflows" element={<WorkflowsPage />} />
                  <Route path="workflows/:id" element={<WorkflowDetailPage />} />
                  <Route path="audit" element={<AuditPage />} />
                  <Route path="permissions" element={<PermissionsPage />} />
                  <Route path="settings" element={<SettingsPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  )
}
