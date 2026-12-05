import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Bell,
  ChevronRight,
  CreditCard,
  FileBarChart,
  GitBranch,
  LayoutDashboard,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { Overview } from '@shared/types'
import { useTheme } from '../lib/theme'
import { useApi } from '../lib/useApi'
import { cx } from './ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Operate',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/intent', label: 'Intent Workspace', icon: Sparkles },
    ],
  },
  {
    title: 'Business',
    items: [
      { to: '/products', label: 'Products', icon: Package },
      { to: '/payments', label: 'Payments', icon: CreditCard },
      { to: '/reports', label: 'Reports', icon: FileBarChart },
    ],
  },
  {
    title: 'Platform',
    items: [
      { to: '/workflows', label: 'Workflow History', icon: GitBranch },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText },
      { to: '/permissions', label: 'Permissions', icon: ShieldCheck },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
]

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/intent': 'Intent Workspace',
  '/products': 'Products',
  '/payments': 'Payments',
  '/reports': 'Reports',
  '/workflows': 'Workflow History',
  '/audit': 'Audit Logs',
  '/permissions': 'Permissions',
  '/settings': 'Settings',
}

function LogoMark() {
  return (
    <span className="relative flex size-[34px] shrink-0 items-center justify-center overflow-hidden rounded-[11px] bg-gradient-to-br from-[#f9cda5] via-accent to-[#d07a3c] text-[#211206] shadow-[0_1px_0_rgba(255,255,255,0.4)_inset,0_12px_26px_-12px_rgba(243,178,120,0.6)]">
      <svg viewBox="0 0 50 50" className="size-[22px]" fill="currentColor" aria-hidden="true">
        <path d="M24.7 0C11.1 0 0 11.1 0 24.7C0 38.3 11.1 49.4 24.7 49.4C38.3 49.4 49.4 38.3 49.4 24.7C49.4 11.1 38.3 0 24.7 0ZM6.9 24.7C6.9 19.6 9.1 14.9 12.6 11.7C14 10.4 16.4 10.8 17.4 12.5L23.6 23.2C24.2 24.2 24.2 25.4 23.6 26.4L17.4 37.1C16.4 38.9 14 39.2 12.5 37.8C9.1 34.4 6.9 29.8 6.9 24.7ZM32 36.9L25.8 26.2C25.2 25.2 25.2 24 25.8 23L32 12.3C33 10.6 35.3 10.2 36.8 11.5C40.3 14.7 42.5 19.4 42.5 24.5C42.5 29.6 40.3 34.3 36.8 37.5C35.3 39.1 33 38.7 32 36.9Z" />
      </svg>
    </span>
  )
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      {!compact ? (
        <span className="min-w-0">
          <span className="block truncate text-[14.5px] font-semibold tracking-[-0.02em] text-ink">
            WebIntent<span className="text-accent">OS</span>
          </span>
          <span className="block font-mono text-[8.5px] uppercase tracking-[0.22em] text-faint">intent runtime</span>
        </span>
      ) : null}
    </div>
  )
}

export function AppShell() {
  const { mode, toggle } = useTheme()
  const { pathname } = useLocation()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('wios.sidebar') === 'collapsed')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const notificationsRef = useRef<HTMLDivElement>(null)
  const { data: overview } = useApi<Overview>('/overview')

  useEffect(() => {
    localStorage.setItem('wios.sidebar', collapsed ? 'collapsed' : 'open')
  }, [collapsed])

  useEffect(() => {
    setMobileOpen(false)
    setNotificationsOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!notificationsOpen) return
    const onClick = (event: MouseEvent) => {
      if (!notificationsRef.current?.contains(event.target as Node)) setNotificationsOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [notificationsOpen])

  const title = pathname.startsWith('/workflows/') ? 'Execution detail' : (TITLES[pathname] ?? 'WebIntentOS')
  const awaiting = overview?.stats.awaitingApproval ?? 0
  const failed = overview?.stats.failed ?? 0
  const notificationCount = awaiting + failed

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className={cx('flex h-16 items-center border-b border-line', collapsed ? 'justify-center px-3' : 'justify-between px-4')}>
        <Link to="/" className="rounded-lg" aria-label="WebIntentOS home">
          <Brand compact={collapsed} />
        </Link>
        {!collapsed ? (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="rounded-lg p-1.5 text-faint transition hover:bg-raised hover:text-ink"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose size={15} />
          </button>
        ) : null}
      </div>

      <nav className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
        {GROUPS.map((group) => {
          const items = group.items
          if (!items.length) return null
          return (
            <div key={group.title} className="mb-5 last:mb-0">
              {!collapsed ? (
                <p className="mb-1.5 px-2.5 font-mono text-[9.5px] uppercase tracking-[0.16em] text-faint">
                  {group.title}
                </p>
              ) : (
                <div className="mx-auto mb-2 h-px w-6 bg-line" />
              )}
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      title={item.label}
                      className={({ isActive }) =>
                        cx(
                          'group relative flex items-center rounded-[10px] text-[12.5px] font-medium transition',
                          collapsed ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-3 py-2',
                          isActive
                            ? 'bg-accent-soft text-ink shadow-[inset_0_0_0_1px_var(--color-accent-line)]'
                            : 'text-muted hover:bg-raised hover:text-ink',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && !collapsed ? (
                            <span className="absolute left-0 h-3.5 w-[2px] rounded-full bg-accent" />
                          ) : null}
                          <item.icon
                            size={15}
                            strokeWidth={1.9}
                            className={isActive ? 'text-accent' : 'text-faint group-hover:text-body'}
                          />
                          {!collapsed ? <span className="truncate">{item.label}</span> : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>

      <div className="border-t border-line p-2.5">
        {collapsed ? (
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={toggle}
              className="rounded-lg p-2 text-faint transition hover:bg-raised hover:text-ink"
              aria-label="Toggle theme"
            >
              {mode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="rounded-lg p-2 text-faint transition hover:bg-raised hover:text-ink"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen size={15} />
            </button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-2.5">
              <span className="pulse-dot size-1.5 rounded-full bg-ok" />
              <span className="text-[11px] text-muted">Workspace ready</span>
              <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.1em] text-faint">local</span>
            </div>
            <button
              type="button"
              onClick={toggle}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-muted transition hover:bg-raised hover:text-ink"
            >
              {mode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
              Switch to {mode === 'dark' ? 'light' : 'dark'} theme
            </button>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-canvas">
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-[linear-gradient(180deg,var(--canvas-2),var(--canvas))] md:block',
          collapsed ? 'w-[68px]' : 'w-[252px]',
        )}
        aria-label="Main navigation"
      >
        {sidebar}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
          />
          <aside className="animate-fade-up relative h-full w-[268px] border-r border-line bg-surface">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-faint hover:bg-raised hover:text-ink"
              aria-label="Close navigation"
            >
              <X size={16} />
            </button>
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className={cx('transition-[padding] duration-200', collapsed ? 'md:pl-[68px]' : 'md:pl-[252px]')}>
        <header className="sticky top-0 z-30 flex h-[70px] items-center justify-between gap-3 border-b border-line bg-canvas/75 px-4 backdrop-blur-2xl md:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-muted transition hover:bg-raised hover:text-ink md:hidden"
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>
            <span className="hidden items-center gap-1.5 text-[11.5px] text-faint sm:flex">
              WebIntentOS
              <ChevronRight size={12} />
            </span>
            <span className="truncate text-[13.5px] font-medium text-ink">{title}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Link
              to="/intent"
              className="hidden h-9 items-center gap-1.5 rounded-[10px] bg-accent px-3.5 text-[12.5px] font-medium text-[#08090d] shadow-[0_1px_0_rgba(255,255,255,0.25)_inset] transition hover:bg-accent-strong sm:inline-flex"
            >
              <Sparkles size={14} />
              New intent
            </Link>

            <div ref={notificationsRef} className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((open) => !open)}
                className="relative flex size-9 items-center justify-center rounded-[10px] border border-line bg-surface text-muted transition hover:border-line-strong hover:text-ink"
                aria-label="Notifications"
                aria-expanded={notificationsOpen}
              >
                <Bell size={15} />
                {notificationCount > 0 ? (
                  <span className="absolute right-1.5 top-1.5 flex size-4 items-center justify-center rounded-full bg-bad text-[8.5px] font-semibold text-white">
                    {notificationCount > 9 ? '9+' : notificationCount}
                  </span>
                ) : null}
              </button>
              {notificationsOpen ? (
                <div className="animate-fade-up absolute right-0 top-full z-40 mt-2 w-[min(88vw,340px)] overflow-hidden rounded-xl border border-line bg-surface shadow-[0_30px_60px_-30px_rgba(0,0,0,0.9)]">
                  <div className="border-b border-line px-4 py-2.5">
                    <p className="text-[12px] font-medium text-ink">Notifications</p>
                  </div>
                  {overview ? (
                    <ul className="divide-y divide-line text-[12px]">
                      {awaiting > 0 ? (
                        <li>
                          <Link
                            to="/workflows?status=awaiting_approval"
                            className="flex gap-2.5 px-4 py-3 transition hover:bg-raised"
                          >
                            <span className="mt-1 size-1.5 shrink-0 rounded-full bg-warn" />
                            <span>
                              <span className="block font-medium text-ink">{awaiting} awaiting approval</span>
                              <span className="block text-[11px] text-muted">
                                Destructive actions are paused until someone confirms them.
                              </span>
                            </span>
                          </Link>
                        </li>
                      ) : null}
                      {failed > 0 ? (
                        <li>
                          <Link
                            to="/workflows?status=failed"
                            className="flex gap-2.5 px-4 py-3 transition hover:bg-raised"
                          >
                            <span className="mt-1 size-1.5 shrink-0 rounded-full bg-bad" />
                            <span>
                              <span className="block font-medium text-ink">{failed} failed execution{failed === 1 ? '' : 's'}</span>
                              <span className="block text-[11px] text-muted">Open the workflow to inspect and retry.</span>
                            </span>
                          </Link>
                        </li>
                      ) : null}
                      {awaiting === 0 && failed === 0 ? (
                        <li className="px-4 py-5 text-center text-[11.5px] text-muted">
                          Nothing needs attention. All executions are healthy.
                        </li>
                      ) : null}
                    </ul>
                  ) : (
                    <p className="px-4 py-4 text-[11.5px] text-muted">Loading activity…</p>
                  )}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              onClick={toggle}
              className="flex size-9 items-center justify-center rounded-[10px] border border-line bg-surface text-muted transition hover:border-line-strong hover:text-ink"
              aria-label="Toggle colour theme"
            >
              {mode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

          </div>
        </header>

        <main className="mx-auto w-full max-w-[1460px] px-4 py-6 sm:px-6 md:px-8 md:py-9">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
