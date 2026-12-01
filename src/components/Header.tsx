import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Moon, Radar, Search, Sun } from 'lucide-react'
import { isAddress40 } from '@/lib/format'
import { FLOW_TOKENS, type FlowToken } from '@/lib/tokens'
import { AlertsPopover } from '@/components/AlertsPopover'
import type { useAlerts } from '@/hooks/useAlerts'
import type { Theme } from '@/hooks/useTheme'
import type { AppView } from '@/lib/view'

interface Props {
  onSearch?: (address: string) => void
  token?: FlowToken
  onTokenChange?: (symbol: string) => void
  alerts?: ReturnType<typeof useAlerts>
  theme: Theme
  onToggleTheme: () => void
  view: AppView
  onViewChange: (view: AppView) => void
  /** The swaps view needs the optional indexer; hide its tab when the indexer is not reachable. */
  swapsAvailable: boolean
}

export function Header({ onSearch, token, onTokenChange, alerts, theme, onToggleTheme, view, onViewChange, swapsAvailable }: Props) {
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // "/" focuses the search box, like most trading terminals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (!isAddress40(v)) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    onSearch?.(v)
    setValue('')
  }

  return (
    <header className="sticky top-0 z-20 shrink-0 border-b border-[var(--border)] bg-[var(--bg-header)] backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--accent)] text-[var(--on-accent)]">
            <Radar size={18} aria-hidden />
          </span>
          <p className="display text-base font-bold leading-none">Sonar</p>
        </div>

        {swapsAvailable && (
          <div className="flex items-center gap-0.5 rounded-lg bg-[var(--surface-muted)] p-0.5" role="tablist" aria-label="View">
            <button
              role="tab"
              aria-selected={view === 'flow'}
              onClick={() => onViewChange('flow')}
              className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors ${
                view === 'flow' ? 'bg-[var(--surface-strong)] text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Transfers
            </button>
            <button
              role="tab"
              aria-selected={view === 'swaps'}
              onClick={() => onViewChange('swaps')}
              className={`flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                view === 'swaps' ? 'bg-[var(--surface-strong)] text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Swaps
            </button>
          </div>
        )}

        {token && onTokenChange && FLOW_TOKENS.length > 1 && (
          <div className="flex items-center gap-0.5 rounded-lg bg-[var(--surface-muted)] p-0.5" role="tablist" aria-label="Token">
            {FLOW_TOKENS.map((t) => (
              <button
                key={t.symbol}
                role="tab"
                aria-selected={token.symbol === t.symbol}
                onClick={() => onTokenChange(t.symbol)}
                className={`h-8 rounded-md px-3 text-xs font-semibold transition-colors ${
                  token.symbol === t.symbol ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t.symbol}
              </button>
            ))}
          </div>
        )}

        {onSearch && (
        <form onSubmit={submit} className="order-last w-full md:order-none md:max-w-lg md:flex-1">
          <label className="relative block">
            <span className="sr-only">Search wallet address</span>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--subtle)]" aria-hidden />
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setInvalid(false)
              }}
              placeholder="Search wallet address (0x…)"
              spellCheck={false}
              className={`num h-9 w-full rounded-lg border bg-[var(--surface-muted)] pl-9 pr-3 text-[13px] text-[var(--ink)] outline-none placeholder:text-[var(--subtle)] focus:border-[var(--accent)] ${
                invalid ? 'border-[var(--danger)]' : 'border-[var(--border)]'
              }`}
            />
            {!value && (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-[var(--border)] px-1.5 text-[10px] text-[var(--subtle)] sm:block">
                /
              </kbd>
            )}
          </label>
          {invalid && <p className="mt-1 text-xs text-[var(--danger)]">Enter a valid 42-character address.</p>}
        </form>
        )}

        <div className="ml-auto flex items-center gap-2">
          {alerts && <AlertsPopover alerts={alerts} />}
          <button
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink-2)] hover:text-[var(--accent)]"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <ConnectKitButton.Custom>
            {({ isConnected, show, truncatedAddress, ensName }) => (
              <button
                onClick={show}
                className="h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--on-accent)] transition-colors hover:bg-[var(--accent-hover)]"
              >
                {isConnected ? (ensName ?? truncatedAddress) : 'Connect wallet'}
              </button>
            )}
          </ConnectKitButton.Custom>
        </div>
      </div>
    </header>
  )
}
