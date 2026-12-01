import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { FlowTransfer } from '@/lib/stats'
import { compactUsdc, shortAddr } from '@/lib/format'
import { USDC_DECIMALS } from '@/onchain-facts'
import { useLabels } from '@/context/labels-context'

const SETTINGS_KEY = 'arcpulse:alerts:v1'
const MAX_ALERTS = 40
const MAX_TOASTS_PER_BATCH = 3

export interface AlertSettings {
  enabled: boolean
  whaleMin: number
  followed: boolean
}

export interface AlertItem {
  id: string
  kind: 'whale' | 'followed'
  transfer: FlowTransfer
  symbol: string
  at: number
}

const DEFAULTS: AlertSettings = { enabled: true, whaleMin: 10_000, followed: true }

function load(): AlertSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const p = raw ? (JSON.parse(raw) as Partial<AlertSettings>) : {}
    return {
      enabled: typeof p.enabled === 'boolean' ? p.enabled : DEFAULTS.enabled,
      whaleMin: typeof p.whaleMin === 'number' && p.whaleMin >= 0 ? p.whaleMin : DEFAULTS.whaleMin,
      followed: typeof p.followed === 'boolean' ? p.followed : DEFAULTS.followed,
    }
  } catch {
    return DEFAULTS
  }
}

export function useAlerts(followed: string[], symbol: string) {
  const { getLabel } = useLabels()
  const [settings, setSettings] = useState<AlertSettings>(load)
  const [alerts, setAlerts] = useState<AlertItem[]>([])
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  }, [settings])

  const name = useCallback((a: string) => getLabel(a) ?? shortAddr(a), [getLabel])

  /** Called by the data feed with transfers it has not shown before. */
  const onNew = useCallback(
    (fresh: FlowTransfer[]) => {
      if (!settings.enabled) return
      const follow = new Set(followed.map((a) => a.toLowerCase()))
      const created: AlertItem[] = []
      for (const t of fresh) {
        const isFollowed = settings.followed && (follow.has(t.from.toLowerCase()) || follow.has(t.to.toLowerCase()))
        const isWhale = settings.whaleMin > 0 && Number(t.value) / 10 ** USDC_DECIMALS >= settings.whaleMin
        if (!isFollowed && !isWhale) continue
        created.push({ id: t.id, kind: isFollowed ? 'followed' : 'whale', transfer: t, symbol, at: Date.now() })
      }
      if (created.length === 0) return
      setAlerts((prev) => [...created, ...prev].slice(0, MAX_ALERTS))
      setUnread((u) => u + created.length)
      for (const a of created.slice(0, MAX_TOASTS_PER_BATCH)) {
        const t = a.transfer
        toast(a.kind === 'followed' ? 'Followed wallet moved funds' : 'Large transfer', {
          description: `${name(t.from)} to ${name(t.to)}: ${compactUsdc(t.value)} ${symbol}`,
        })
      }
    },
    [settings, followed, symbol, name],
  )

  const markRead = useCallback(() => setUnread(0), [])
  const clear = useCallback(() => {
    setAlerts([])
    setUnread(0)
  }, [])

  return { settings, setSettings, alerts, unread, markRead, clear, onNew, symbol }
}
