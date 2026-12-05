import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

type Tone = 'success' | 'error' | 'info'

interface Toast {
  id: number
  tone: Tone
  message: string
}

interface ToastValue {
  push: (tone: Tone, message: string) => void
}

const ToastContext = createContext<ToastValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const counter = useRef(0)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const push = useCallback(
    (tone: Tone, message: string) => {
      counter.current += 1
      const id = counter.current
      setToasts((current) => [...current.slice(-2), { id, tone, message }])
      setTimeout(() => dismiss(id), 5200)
    },
    [dismiss],
  )

  const value = useMemo<ToastValue>(() => ({ push }), [push])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[80] flex w-[min(92vw,380px)] flex-col gap-2">
        {toasts.map((toast) => {
          const Icon = toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? AlertTriangle : Info
          const tone =
            toast.tone === 'success'
              ? 'border-ok/30 bg-ok-soft text-ok'
              : toast.tone === 'error'
                ? 'border-bad/30 bg-bad-soft text-bad'
                : 'border-info/30 bg-info-soft text-info'
          return (
            <div
              key={toast.id}
              role="status"
              className="animate-fade-up pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.8)]"
            >
              <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border ${tone}`}>
                <Icon size={13} strokeWidth={2.2} />
              </span>
              <p className="flex-1 text-[13px] leading-relaxed text-body">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="text-faint transition hover:text-ink"
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastValue {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside ToastProvider')
  return context
}
