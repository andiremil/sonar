import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import type { SwapAlertSettings } from '@/hooks/useSwapAlerts'

interface Props {
  settings: SwapAlertSettings
  onChange: (patch: Partial<SwapAlertSettings>) => void
}

export function SwapAlertsMenu({ settings, onChange }: Props) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const open = pos !== null
  const setOpen = (v: boolean) => {
    if (!v) setPos(null)
  }
  const ref = useRef<HTMLDivElement>(null)
  const [minText, setMinText] = useState(String(settings.bigBuyMin))

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const commitMin = () => {
    const n = Number(minText)
    if (Number.isFinite(n) && n > 0) onChange({ bigBuyMin: n })
    else setMinText(String(settings.bigBuyMin))
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={(e) => {
          if (open) {
            setPos(null)
            return
          }
          // fixed position so the menu is not clipped by the scrolling stats strip
          const r = e.currentTarget.getBoundingClientRect()
          setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
        }}
        aria-label="Swap alerts"
        aria-expanded={open}
        className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-2)] hover:text-[var(--accent)]"
      >
        {settings.enabled ? <Bell size={15} /> : <BellOff size={15} />}
      </button>
      {pos && (
        <div
          style={{ top: pos.top, right: pos.right }}
          className="fixed z-50 w-[min(92vw,300px)] rounded-xl border border-[var(--border)] bg-[var(--bg-solid)] p-3 shadow-2xl"
        >
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            Swap alerts
            <Switch checked={settings.enabled} onChange={(v) => onChange({ enabled: v })} label="Turn swap alerts on or off" />
          </label>
          <p className="mt-1 text-[11px] text-[var(--subtle)]">Alerts show while this page is open. Suspected fakes never trigger one.</p>

          <div className={`mt-3 space-y-3 ${settings.enabled ? '' : 'pointer-events-none opacity-50'}`}>
            <div>
              <label className="flex items-center justify-between gap-3 text-sm">
                Big buys
                <Switch checked={settings.bigBuy} onChange={(v) => onChange({ bigBuy: v })} label="Alert on big buys" />
              </label>
              <label className="mt-1.5 flex items-center gap-2 text-xs text-[var(--muted)]">
                At or above
                <span className="flex h-8 items-center rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2">
                  <span className="text-[var(--subtle)]">$</span>
                  <input
                    value={minText}
                    onChange={(e) => setMinText(e.target.value.replace(/[^0-9.]/g, ''))}
                    onBlur={commitMin}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitMin()
                    }}
                    inputMode="decimal"
                    aria-label="Minimum buy size in dollars"
                    className="num w-20 bg-transparent pl-1 text-sm outline-none"
                  />
                </span>
              </label>
            </div>
            <label className="flex items-center justify-between gap-3 text-sm">
              New tokens
              <Switch checked={settings.newTokens} onChange={(v) => onChange({ newTokens: v })} label="Alert on new tokens" />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-[var(--accent)]' : 'bg-[var(--surface-strong)]'}`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`}
      />
    </button>
  )
}
