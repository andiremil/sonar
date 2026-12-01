import { useEffect, useRef, useState } from 'react'
import { getAddress } from 'viem'
import type { WalletStat } from '@/lib/stats'
import type { Series } from '@/lib/series'
import { USDC_DECIMALS } from '@/onchain-facts'

interface ApiSummary {
  rangeSeconds: number
  oldestBlock: number
  targetBlock: number
  coveredSeconds: number
  totals: { volume: number; count: number; wallets: number }
  series: Series
  wallets: { a: string; rec: number; sent: number; n: number; last: number }[]
}

export interface HistoryData {
  rangeSeconds: number
  coveredSeconds: number
  /** Blocks the indexer still has to backfill to reach its target depth. */
  blocksRemaining: number
  totals: { volume: number; count: number; wallets: number }
  series: Series
  wallets: WalletStat[]
}

export interface HistoryState {
  /** null until the first probe finishes. */
  available: boolean | null
  data: HistoryData | null
}

const toRaw = (x: number) => BigInt(Math.round(x * 10 ** USDC_DECIMALS))
const REFRESH_MS = 15_000
const REPROBE_MS = 30_000
const WARMUP_MS = 3_000

function parse(s: ApiSummary): HistoryData {
  return {
    rangeSeconds: s.rangeSeconds,
    coveredSeconds: s.coveredSeconds,
    blocksRemaining: Math.max(0, s.oldestBlock - s.targetBlock),
    totals: s.totals,
    series: s.series,
    wallets: s.wallets.map((w) => {
      const received = toRaw(w.rec)
      const sent = toRaw(w.sent)
      return {
        address: getAddress(w.a),
        received,
        sent,
        net: received - sent,
        volume: received + sent,
        txCount: w.n,
        lastTs: w.last,
      }
    }),
  }
}

/**
 * Longer-range aggregates from the optional indexer (`bun run server`).
 * With rangeSeconds = 0 it only checks whether the indexer is reachable.
 */
export function useHistory(symbol: string, rangeSeconds: number): HistoryState {
  const [state, setState] = useState<HistoryState>({ available: null, data: null })
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    const ctl = { cancelled: false }

    const schedule = (ms: number) => {
      if (!ctl.cancelled) timerRef.current = setTimeout(() => void load(), ms)
    }

    const load = async () => {
      try {
        const url = rangeSeconds > 0 ? `/api/summary?token=${symbol}&range=${rangeSeconds}` : '/api/status'
        const res = await fetch(url)
        if (ctl.cancelled) return
        if (res.status === 503) {
          setState((p) => ({ ...p, available: true }))
          schedule(WARMUP_MS)
          return
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const body: unknown = await res.json()
        if (ctl.cancelled) return
        if (rangeSeconds > 0) {
          setState({ available: true, data: parse(body as ApiSummary) })
          schedule(REFRESH_MS)
        } else {
          setState((p) => ({ ...p, available: true }))
        }
      } catch {
        if (ctl.cancelled) return
        setState((p) => ({ ...p, available: false }))
        schedule(REPROBE_MS)
      }
    }

    void load()
    return () => {
      ctl.cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [symbol, rangeSeconds])

  return state
}
