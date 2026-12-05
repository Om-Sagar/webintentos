import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

type Mode = 'dark' | 'light'

interface ThemeValue {
  mode: Mode
  toggle: () => void
}

const ThemeContext = createContext<ThemeValue | null>(null)

function initialMode(): Mode {
  try {
    const saved = localStorage.getItem('wios.theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* ignore private-mode failures */
  }
  return 'dark'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>(initialMode)

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', mode === 'dark')
    root.classList.toggle('light', mode === 'light')
    const meta = document.querySelector('meta[name="theme-color"]')
    meta?.setAttribute('content', mode === 'dark' ? '#07080c' : '#f5f6f9')
    try {
      localStorage.setItem('wios.theme', mode)
    } catch {
      /* ignore */
    }
  }, [mode])

  const value = useMemo<ThemeValue>(
    () => ({ mode, toggle: () => setMode((current) => (current === 'dark' ? 'light' : 'dark')) }),
    [mode],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeValue {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside ThemeProvider')
  return context
}
