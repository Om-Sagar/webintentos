import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'
import { Loader2, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export function cx(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ')
}

/* --------------------------------- Button ---------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
type ButtonSize = 'sm' | 'md' | 'lg'

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-on-accent hover:bg-accent-strong shadow-[0_1px_0_rgba(255,255,255,0.32)_inset,0_12px_26px_-18px_var(--accent)] disabled:bg-accent/50',
  secondary: 'bg-raised text-ink border border-line hover:border-line-strong hover:bg-surface',
  ghost: 'text-muted hover:bg-raised hover:text-ink',
  danger: 'bg-bad/10 text-bad border border-bad/25 hover:bg-bad/20',
  outline: 'border border-line-strong text-body hover:border-accent/60 hover:text-ink',
}

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[12.5px] gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-[13px] gap-2 rounded-[10px]',
  lg: 'h-11 px-5 text-[14px] gap-2 rounded-xl',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: LucideIcon
}) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center font-medium transition duration-150 disabled:cursor-not-allowed disabled:opacity-60',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : Icon ? <Icon size={15} strokeWidth={2} /> : null}
      {children}
    </button>
  )
}

/* ----------------------------------- Card ----------------------------------- */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('card', className)}>{children}</div>
}

export function SectionCard({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cx('card overflow-hidden', className)}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          {description ? <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </section>
  )
}

/* ---------------------------------- Badge ----------------------------------- */

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info'

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'border-line bg-raised text-muted',
  accent: 'border-accent-line bg-accent-soft text-accent',
  ok: 'border-ok/25 bg-ok-soft text-ok',
  warn: 'border-warn/25 bg-warn-soft text-warn',
  bad: 'border-bad/25 bg-bad-soft text-bad',
  info: 'border-info/25 bg-info-soft text-info',
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium leading-[18px]',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Dot({ tone = 'neutral' }: { tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info' }) {
  const colors = {
    neutral: 'bg-faint',
    accent: 'bg-accent',
    ok: 'bg-ok',
    warn: 'bg-warn',
    bad: 'bg-bad',
    info: 'bg-info',
  }
  return <span className={cx('size-1.5 rounded-full', colors[tone])} />
}

/* ---------------------------------- Form ------------------------------------ */

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label?: ReactNode
  hint?: ReactNode
  error?: string | null
  htmlFor?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cx('space-y-1.5', className)}>
      {label ? (
        <label htmlFor={htmlFor} className="flex items-baseline justify-between gap-3 text-[12px] font-medium text-body">
          <span>{label}</span>
          {hint ? <span className="text-[11px] font-normal text-faint">{hint}</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <p className="text-[11.5px] text-bad">{error}</p> : null}
    </div>
  )
}

const fieldShell =
  'w-full rounded-[10px] border border-line bg-canvas-2 px-3 text-[13px] text-ink placeholder:text-faint transition focus:border-accent/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-60'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(fieldShell, 'h-10', className)} />
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(fieldShell, 'py-2.5 leading-relaxed', className)} />
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <select {...props} className={cx(fieldShell, 'h-10 appearance-none pr-8', className)}>
      {children}
    </select>
  )
}

/* ---------------------------------- Modal ----------------------------------- */

/**
 * Rendered into document.body so no ancestor transform, clipping or overflow
 * can trap it. The panel caps itself to the dynamic viewport and the body of
 * the dialog scrolls independently, so long records (product details,
 * comparisons) always remain reachable.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-2xl',
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open || !mounted) return null

  return createPortal(
    <div className="fixed inset-0 z-[90] overflow-y-auto overscroll-contain" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-[3px]"
      />
      <div className="relative flex min-h-full items-end justify-center p-0 sm:items-center sm:p-6">
        <div
          className={cx(
            'animate-fade-up relative flex max-h-[calc(100dvh-0.75rem)] w-full flex-col overflow-hidden rounded-t-[22px] border border-line bg-surface shadow-[0_50px_100px_-40px_rgba(0,0,0,0.95)] sm:max-h-[calc(100dvh-3rem)] sm:rounded-[22px]',
            width,
          )}
        >
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
              {description ? <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{description}</p> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1 rounded-lg p-1.5 text-faint transition hover:bg-raised hover:text-ink"
              aria-label="Close"
            >
              <X size={17} />
            </button>
          </header>
          <div className="can-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
          {footer ? (
            <footer className="shrink-0 border-t border-line bg-canvas-2/40 px-5 py-3.5">
              <div className="flex flex-wrap justify-end gap-2">{footer}</div>
            </footer>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/* -------------------------------- Feedback ---------------------------------- */

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-[12.5px] text-muted">
      <Loader2 size={15} className="animate-spin text-accent" />
      {label ?? 'Loading…'}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl border border-accent-line bg-accent-soft text-accent">
        <Icon size={20} strokeWidth={1.7} />
      </span>
      <div>
        <p className="font-display text-[21px] text-ink">{title}</p>
        <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">{description}</p>
      </div>
      {action}
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border border-bad/25 bg-bad-soft px-4 py-3 text-[12.5px] text-bad">
      <p className="leading-relaxed">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  )
}

/* --------------------------------- Layout ----------------------------------- */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
            <span className="h-px w-5 bg-accent/70" />
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-display text-[32px] leading-[1.05] tracking-[-0.02em] text-ink sm:text-[38px]">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}

export function StatCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string
  value: ReactNode
  detail?: ReactNode
  icon?: LucideIcon
  tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info'
}) {
  const tones = {
    neutral: 'text-muted',
    accent: 'text-accent',
    ok: 'text-ok',
    warn: 'text-warn',
    bad: 'text-bad',
    info: 'text-info',
  }
  const surfaces = {
    neutral: 'bg-raised border-line',
    accent: 'bg-accent-soft border-accent-line',
    ok: 'bg-ok-soft border-ok/25',
    warn: 'bg-warn-soft border-warn/25',
    bad: 'bg-bad-soft border-bad/25',
    info: 'bg-info-soft border-info/25',
  }
  const glows = {
    neutral: 'via-line-strong',
    accent: 'via-accent',
    ok: 'via-ok',
    warn: 'via-warn',
    bad: 'via-bad',
    info: 'via-info',
  }
  return (
    <div className="card group p-4">
      <span
        aria-hidden
        className={cx(
          'absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent to-transparent opacity-70 transition group-hover:opacity-100',
          glows[tone],
        )}
      />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-faint">{label}</p>
        {Icon ? (
          <span className={cx('flex size-8 items-center justify-center rounded-[10px] border', surfaces[tone], tones[tone])}>
            <Icon size={15} strokeWidth={1.9} />
          </span>
        ) : null}
      </div>
      <p className="mt-2.5 font-display text-[32px] leading-none tracking-[-0.01em] text-ink">{value}</p>
      {detail ? <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{detail}</p> : null}
    </div>
  )
}

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">{children}</table>
    </div>
  )
}

export function Th({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th
      className={cx(
        'border-b border-line bg-canvas-2/60 px-4 py-2.5 text-[10px] font-medium uppercase tracking-[0.1em] text-faint',
        className,
      )}
    >
      {children}
    </th>
  )
}

export function Td({ children, className }: { children?: ReactNode; className?: string }) {
  return <td className={cx('border-b border-line/70 px-4 py-3 text-[12.5px] text-body', className)}>{children}</td>
}

export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <code className={cx('rounded bg-raised px-1.5 py-0.5 font-mono text-[11.5px] text-accent', className)}>
      {children}
    </code>
  )
}
