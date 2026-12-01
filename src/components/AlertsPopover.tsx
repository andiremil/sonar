import { useEffect, useRef, useState } from 'react'
import { Bell, ExternalLink, Trash2 } from 'lucide-react'
import { ARC } from '@/lib/chain'
import type { useAlerts } from '@/hooks/useAlerts'
import { useLabels } from '@/context/labels-context'
import { useNow } from '@/hooks/useNow'
import { compactUsdc, shortAddr, timeAgo } from '@/lib/format'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { currencySign } from '@/lib/tokens'

type Alerts = ReturnType<typeof useAlerts>

export function AlertsPopover({ alerts }: { alerts: Alerts }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { getLabel } = useLabels()
  const now = useNow(5000)
  const { settings, setSettings, unread, markRead, clear, alerts: items } = alerts

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = () => {
    if (!open) markRead()
    setOpen(!open)
  }
  const nm = (a: string) => getLabel(a) ?? shortAddr(a)

  return (
    <div ref={ref} className="relative">
      <button
        onClick={toggle}
        aria-label={`Alerts${unread ? `, ${unread} new` : ''}`}
        aria-expanded={open}
        className="relative grid h-9 w-9 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-2)] hover:text-[var(--accent)]"
      >
        <Bell size={16} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-solid)] shadow-2xl">
          <div className="space-y-3 border-b border-[var(--border)] p-4">
            <div className="flex items-center justify-between">
              <h2 className="display text-base font-semibold">Alerts</h2>
              <Switch
                label="Alerts on"
                checked={settings.enabled}
                onChange={(v) => setSettings({ ...settings, enabled: v })}
              />
            </div>
            <label className="flex items-center justify-between gap-3 text-sm text-[var(--muted)]">
              Large transfer from
              <span className="flex items-center gap-1">
                <span className="text-[var(--subtle)]">{currencySign(alerts.symbol)}</span>
                <input
                  inputMode="numeric"
                  value={settings.whaleMin}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/[^0-9]/g, ''))
                    setSettings({ ...settings, whaleMin: Number.isFinite(n) ? n : 0 })
                  }}
                  aria-label={`Large transfer threshold in ${alerts.symbol}`}
                  className="mono h-9 w-24 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-right text-sm tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </span>
            </label>
            <div className="flex items-center justify-between text-sm text-[var(--muted)]">
              Followed wallets activity
              <Switch
                label="Followed wallets activity"
                checked={settings.followed}
                onChange={(v) => setSettings({ ...settings, followed: v })}
              />
            </div>
          </div>

          <ul className="scroll-thin max-h-72 overflow-y-auto p-2">
            {items.length === 0 && (
              <li className="p-6 text-center text-sm text-[var(--subtle)]">
                No alerts yet. New matching transfers show up here while this page is open.
              </li>
            )}
            {items.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-[var(--surface)]">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ${
                    a.kind === 'followed' ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--surface-strong)] text-[var(--ink-2)]'
                  }`}
                >
                  {a.kind === 'followed' ? 'Follow' : 'Large'}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-[var(--ink-2)]">
                  {nm(a.transfer.from)} → {nm(a.transfer.to)}
                </span>
                <span className="display text-sm font-semibold tabular-nums">{currencySign(a.symbol)}{compactUsdc(a.transfer.value)}</span>
                <span className="mono w-8 text-right text-[10px] text-[var(--subtle)]">{timeAgo(a.at / 1000, now)}</span>
                <a
                  href={buildTxExplorerUrl(ARC.id, a.transfer.hash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View transaction on explorer"
                  className="text-[var(--subtle)] hover:text-[var(--accent)]"
                >
                  <ExternalLink size={13} />
                </a>
              </li>
            ))}
          </ul>
          {items.length > 0 && (
            <button
              onClick={clear}
              className="flex w-full items-center justify-center gap-2 border-t border-[var(--border)] py-3 text-xs text-[var(--subtle)] hover:text-[var(--danger)]"
            >
              <Trash2 size={13} /> Clear alerts
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-muted)]'}`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`}
      />
    </button>
  )
}
