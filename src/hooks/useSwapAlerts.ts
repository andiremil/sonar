import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { compactNumber } from '@/lib/format'
import { safeSymbol, type RecentSwap, type SwapMarket } from '@/lib/swaps'

const KEY = 'sonar:swap-alerts:v1'
const NEW_TOKEN_WINDOW_S = 3600
const MAX_TOASTS_PER_UPDATE = 3

export interface SwapAlertSettings {
  enabled: boolean
  bigBuy: boolean
  bigBuyMin: number
  newTokens: boolean
}

const DEFAULTS: SwapAlertSettings = { enabled: true, bigBuy: true, bigBuyMin: 500, newTokens: true }

function load(): SwapAlertSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULTS
    const p = JSON.parse(raw) as Partial<SwapAlertSettings>
    return {
      enabled: p.enabled ?? DEFAULTS.enabled,
      bigBuy: p.bigBuy ?? DEFAULTS.bigBuy,
      bigBuyMin: typeof p.bigBuyMin === 'number' && p.bigBuyMin > 0 ? p.bigBuyMin : DEFAULTS.bigBuyMin,
      newTokens: p.newTokens ?? DEFAULTS.newTokens,
    }
  } catch {
    return DEFAULTS
  }
}

/**
 * Pops a notification for large buys and for tokens whose first pool was just created.
 * It only looks at data the page already polls, so alerts work while this view is open.
 */
export function useSwapAlerts(swaps: RecentSwap[], markets: SwapMarket[], onOpenToken: (token: string) => void) {
  const [settings, setSettings] = useState<SwapAlertSettings>(load)
  const seenSwaps = useRef<{ ready: boolean; ids: Set<string> }>({ ready: false, ids: new Set() })
  const seenTokens = useRef<{ ready: boolean; ids: Set<string> }>({ ready: false, ids: new Set() })

  const update = useCallback((patch: Partial<SwapAlertSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }, [])

  // Big buys
  useEffect(() => {
    if (swaps.length === 0) return
    const seen = seenSwaps.current
    const fresh = swaps.filter((s) => !seen.ids.has(s.id))
    for (const s of fresh) seen.ids.add(s.id)
    if (!seen.ready) {
      seen.ready = true // the first batch is history, not news
      return
    }
    if (!settings.enabled || !settings.bigBuy) return
    const big = fresh.filter((s) => s.side === 'buy' && s.usdc >= settings.bigBuyMin && s.trust !== 'fake')
    big.slice(0, MAX_TOASTS_PER_UPDATE).forEach((s) => {
      toast(`Big buy: $${compactNumber(s.usdc)} of ${safeSymbol(s.symbol)}`, {
        description: s.trust === 'official' ? 'Official Arc token' : 'Check the contract address before trusting this token',
        action: { label: 'View', onClick: () => onOpenToken(s.token) },
      })
    })
    if (big.length > MAX_TOASTS_PER_UPDATE) toast(`${big.length - MAX_TOASTS_PER_UPDATE} more big buys`)
  }, [swaps, settings, onOpenToken])

  // Tokens that just got their first pool
  useEffect(() => {
    if (markets.length === 0) return
    const seen = seenTokens.current
    const fresh = markets.filter((m) => !seen.ids.has(m.token))
    for (const m of fresh) seen.ids.add(m.token)
    if (!seen.ready) {
      seen.ready = true
      return
    }
    if (!settings.enabled || !settings.newTokens) return
    const nowS = Math.floor(Date.now() / 1000)
    const added = fresh.filter((m) => m.trust !== 'fake' && m.quality === 'ok' && m.createdT !== null && nowS - m.createdT < NEW_TOKEN_WINDOW_S)
    added.slice(0, MAX_TOASTS_PER_UPDATE).forEach((m) => {
      toast(`New token trading: ${safeSymbol(m.symbol)}`, {
        description: `First pool created in the last hour. $${compactNumber(m.volume)} traded so far.`,
        action: { label: 'View', onClick: () => onOpenToken(m.token) },
      })
    })
  }, [markets, settings, onOpenToken])

  return { settings, update }
}
