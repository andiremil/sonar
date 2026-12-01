import { handleLocalSwaps, startLocalSwaps } from '@/lib/swapsLocal'

/*
 * Fetch wrapper for the data API. The swap routes come from the data server when one is reachable; on a
 * static deploy (no server) they are answered by the in-browser reader instead.
 */
let mode: 'unknown' | 'server' | 'browser' = 'unknown'
let probe: Promise<void> | null = null

async function detect() {
  try {
    const res = await fetch('/api/swaps/status')
    mode = res.ok && (res.headers.get('content-type') ?? '').includes('json') ? 'server' : 'browser'
  } catch {
    mode = 'browser'
  }
}

export async function apiFetch(url: string): Promise<Response> {
  if (!url.startsWith('/api/swaps/')) return fetch(url)
  if (mode === 'unknown') {
    probe ??= detect()
    await probe
  }
  if (mode === 'server') return fetch(url)
  startLocalSwaps()
  return handleLocalSwaps(new URL(url, window.location.origin))
}
