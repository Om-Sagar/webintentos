import { useCallback, useEffect, useState } from 'react'

import { api, ApiError } from './api'

interface State<T> {
  data: T | null
  loading: boolean
  error: string | null
}

export function useApi<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ data: null, loading: Boolean(path), error: null })
  const [nonce, setNonce] = useState(0)

  const reload = useCallback(() => setNonce((value) => value + 1), [])
  const setData = useCallback((data: T) => setState({ data, loading: false, error: null }), [])

  useEffect(() => {
    if (!path) {
      setState({ data: null, loading: false, error: null })
      return
    }
    let active = true
    setState((current) => ({ data: current.data, loading: true, error: null }))
    api
      .get<T>(path)
      .then((data) => {
        if (active) setState({ data, loading: false, error: null })
      })
      .catch((error: ApiError) => {
        if (active) setState({ data: null, loading: false, error: error.message })
      })
    return () => {
      active = false
    }
  }, [path, nonce])

  return { ...state, reload, setData }
}
