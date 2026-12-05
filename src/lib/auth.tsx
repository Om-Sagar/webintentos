import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import type { MeResponse, PermissionKey, SessionUser } from '@shared/types'
import { api, ApiError } from './api'

interface AuthValue {
  user: SessionUser | null
  permissions: PermissionKey[]
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  can: (permission: PermissionKey) => boolean
}

const AuthContext = createContext<AuthValue | null>(null)

/**
 * There is no sign-in flow: the local workspace always opens as its owner.
 * The backend resolves the same workspace user for every request, so the
 * frontend identity here is display-only.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [permissions, setPermissions] = useState<PermissionKey[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const me = await api.get<MeResponse>('/auth/me')
      setUser(me.user)
      setPermissions(me.permissions)
    } catch (caught) {
      setUser(null)
      setPermissions([])
      setError(caught instanceof ApiError ? caught.message : 'The workspace API is unreachable.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const can = useCallback((permission: PermissionKey) => permissions.includes(permission), [permissions])

  const value = useMemo<AuthValue>(
    () => ({ user, permissions, loading, error, refresh, can }),
    [user, permissions, loading, error, refresh, can],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
