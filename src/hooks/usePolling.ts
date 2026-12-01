import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '@/lib/api'

export type PollStatus = 'loading' | 'ready' | 'warming' | 'unavailable'

interface PollState<T> {
  url: string | null
  data: T | null
  status: PollStatus
}

/**
 * Fetches a JSON endpoint on an interval. Pass url = null to pause.
 * A 503 means the server is up but still warming, anything else that fails means unavailable.
 */
export function usePolling<T>(url: string | null, intervalMs: number): { data: T | null; status: PollStatus } {
  const [state, setState] = useState<PollState<T>>({ url: null, data: null, status: 'loading' })
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (!url) return
    const ctl = { cancelled: false }

    const load = async () => {
      let next: PollStatus = 'ready'
      let data: T | null = null
      try {
        const res = await apiFetch(url)
        if (ctl.cancelled) return
        if (res.status === 503) next = 'warming'
        else if (!res.ok) next = 'unavailable'
        else data = (await res.json()) as T
      } catch {
        if (ctl.cancelled) return
        next = 'unavailable'
      }
      if (ctl.cancelled) return
      setState((p) => ({ url, data: data ?? (p.url === url ? p.data : null), status: next }))
      timerRef.current = setTimeout(() => void load(), next === 'unavailable' ? intervalMs * 4 : intervalMs)
    }

    void load()
    return () => {
      ctl.cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [url, intervalMs])

  if (!url || state.url !== url) return { data: null, status: 'loading' }
  return { data: state.data, status: state.status }
}
