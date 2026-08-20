import { useCallback, useEffect, useRef, useState } from 'react'

// In dev, Vite proxies /api and /health to the local FastAPI process.
// In production, set VITE_API_BASE to the deployed API origin.
const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor({ kind, message, hint, status }) {
    super(message)
    this.kind = kind
    this.hint = hint
    this.status = status
  }
}

export async function apiGet(path, { signal } = {}) {
  let res
  try {
    res = await fetch(`${BASE}${path}`, { signal, headers: { Accept: 'application/json' } })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new ApiError({
      kind: 'network',
      message: 'Could not reach the API.',
      hint: 'Is the backend running, and is VITE_API_BASE pointing at it?',
      status: 0,
    })
  }

  let body = null
  try {
    body = await res.json()
  } catch {
    /* non-JSON error page */
  }

  if (!res.ok) {
    const envelope = body?.error
    throw new ApiError({
      kind: envelope?.kind || (res.status === 404 ? 'not_found' : 'http_error'),
      message: envelope?.message || body?.detail || `Request failed (${res.status}).`,
      hint: envelope?.hint,
      status: res.status,
    })
  }
  return body
}

/**
 * Data-fetching hook with the three states every view in this app renders:
 * loading, error, and loaded-but-empty.
 */
export function useApi(path, deps = [], { skip = false } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !skip })
  const [nonce, setNonce] = useState(0)
  const mounted = useRef(true)

  // Set on mount as well as cleared on unmount: React 18 StrictMode mounts,
  // unmounts and remounts in development, and a flag that is only ever cleared
  // would leave every later response discarded.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (skip || !path) {
      setState({ data: null, error: null, loading: false })
      return
    }
    const ctrl = new AbortController()
    setState((s) => ({ ...s, loading: true, error: null }))
    apiGet(path, { signal: ctrl.signal })
      .then((data) => mounted.current && setState({ data, error: null, loading: false }))
      .catch((err) => {
        if (err.name === 'AbortError') return
        mounted.current && setState({ data: null, error: err, loading: false })
      })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, skip, nonce, ...deps])

  const retry = useCallback(() => setNonce((n) => n + 1), [])
  return { ...state, retry }
}
