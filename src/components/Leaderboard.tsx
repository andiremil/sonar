import { useMemo, useState } from 'react'
import { Star } from 'lucide-react'
import type { WalletStat } from '@/lib/stats'
import { AddressButton } from '@/components/AddressButton'
import { InOutBar } from '@/components/InOutBar'
import { compactUsdc } from '@/lib/format'
import { useSign } from '@/context/token-context'
import { useIsContract } from '@/hooks/useIsContract'

type Tab = 'volume' | 'buyers' | 'sellers'

const TABS: { id: Tab; label: string }[] = [
  { id: 'volume', label: 'Top volume' },
  { id: 'buyers', label: 'Accumulating' },
  { id: 'sellers', label: 'Distributing' },
]

interface Props {
  wallets: WalletStat[]
  selected: string | null
  onSelect: (address: string) => void
  isFollowed: (address: string) => boolean
  onToggleFollow: (address: string) => void
  className?: string
  /** true until the first blocks have been read, so an empty list is not shown as an answer yet */
  loading?: boolean
}

export function Leaderboard({ wallets, selected, onSelect, isFollowed, onToggleFollow, className = '', loading = false }: Props) {
  const [tab, setTab] = useState<Tab>('volume')
  const sign = useSign()
  const [hideContracts, setHideContracts] = useState(true)

  const candidates = useMemo(() => {
    const all = [...wallets]
    const sorted: WalletStat[] =
      tab === 'volume'
        ? all.sort((a, b) => (a.volume === b.volume ? 0 : a.volume > b.volume ? -1 : 1))
        : tab === 'buyers'
          ? all.filter((w) => w.net > 0n).sort((a, b) => (a.net === b.net ? 0 : a.net > b.net ? -1 : 1))
          : all.filter((w) => w.net < 0n).sort((a, b) => (a.net === b.net ? 0 : a.net < b.net ? -1 : 1))
    return sorted.slice(0, 40)
  }, [wallets, tab])

  const isContract = useIsContract(candidates.map((w) => w.address))
  const rows = (hideContracts ? candidates.filter((w) => isContract(w.address) !== true) : candidates).slice(0, 15)

  return (
    <section className={`card flex min-h-0 flex-col overflow-hidden ${className}`} aria-label="Wallet leaderboard">
      <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border)] px-3 pt-2">
        <div className="flex items-center gap-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px h-8 border-b-2 px-2 text-xs font-medium transition-colors ${
                tab === t.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <label className="mb-2 ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-[var(--muted)]">
          <input
            type="checkbox"
            checked={hideContracts}
            onChange={(e) => setHideContracts(e.target.checked)}
            className="h-3 w-3 accent-[var(--accent)]"
          />
          Hide contracts
        </label>
      </div>

      <div className="th flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5">
        <span className="w-5">#</span>
        <span>Wallet</span>
        <span className="ml-auto w-14 text-center">In / out</span>
        <span className="w-[72px] text-right">{tab === 'volume' ? 'Volume' : 'Net'}</span>
        <span className="w-7" />
      </div>

      <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 &&
          (loading ? (
            Array.from({ length: 6 }).map((_, i) => <li key={i} className="mx-3 my-1.5 h-6 animate-pulse rounded bg-[var(--surface-muted)]" />)
          ) : (
            <li className="p-6 text-center text-sm text-[var(--subtle)]">
              {wallets.length > 0 && hideContracts
                ? 'Every top wallet in this window is a contract. Untick "Hide contracts" to see them.'
                : 'No wallet activity in this window yet.'}
            </li>
          ))}
        {rows.map((w, i) => {
          const followed = isFollowed(w.address)
          const metric = tab === 'volume' ? w.volume : w.net < 0n ? -w.net : w.net
          return (
            <li key={w.address} className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)]">
              <span className="num w-5 text-xs text-[var(--subtle)]">{i + 1}</span>
              <span className="flex min-w-0 items-center gap-1">
                <AddressButton address={w.address} onSelect={onSelect} active={selected?.toLowerCase() === w.address.toLowerCase()} />
                {isContract(w.address) === true && (
                  <span className="rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] uppercase tracking-[0.06em] text-[var(--subtle)]">
                    Contract
                  </span>
                )}
              </span>
              <span className="ml-auto">
                <InOutBar received={w.received} sent={w.sent} />
              </span>
              <span
                className={`num w-[72px] text-right text-[13px] font-semibold ${
                  tab === 'buyers' ? 'text-[var(--success)]' : tab === 'sellers' ? 'text-[var(--danger)]' : ''
                }`}
              >
                {tab === 'buyers' ? '+' : tab === 'sellers' ? '-' : ''}
                {sign}
                {compactUsdc(metric)}
              </span>
              <button
                onClick={() => onToggleFollow(w.address)}
                aria-label={followed ? 'Unfollow wallet' : 'Follow wallet'}
                aria-pressed={followed}
                className="grid h-7 w-7 place-items-center rounded text-[var(--subtle)] hover:text-[var(--accent)]"
              >
                <Star size={14} fill={followed ? 'currentColor' : 'none'} className={followed ? 'text-[var(--accent)]' : ''} />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
