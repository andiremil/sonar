import { useMemo } from 'react'
import { Star, X } from 'lucide-react'
import type { WalletStat } from '@/lib/stats'
import { AddressButton } from '@/components/AddressButton'
import { InOutBar } from '@/components/InOutBar'
import { compactUsdc, timeAgo } from '@/lib/format'
import { useNow } from '@/hooks/useNow'
import { useSign } from '@/context/token-context'

interface Props {
  list: string[]
  wallets: WalletStat[]
  selected: string | null
  onSelect: (address: string) => void
  onRemove: (address: string) => void
  className?: string
}

export function Watchlist({ list, wallets, selected, onSelect, onRemove, className = '' }: Props) {
  const stats = useMemo(() => new Map(wallets.map((w) => [w.address.toLowerCase(), w])), [wallets])
  const now = useNow()
  const sign = useSign()

  return (
    <section className={`card flex min-h-0 flex-col overflow-hidden ${className}`} aria-label="Followed wallets">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <Star size={13} className="text-[var(--accent)]" aria-hidden />
        <h2 className="display text-sm font-semibold">Following</h2>
        <span className="num rounded bg-[var(--surface-strong)] px-1.5 text-[11px] text-[var(--muted)]">{list.length}</span>
        <span className="ml-auto text-[11px] text-[var(--subtle)]">Saved in this browser</span>
      </div>
      <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {list.length === 0 && (
          <li className="p-6 text-center text-sm text-[var(--subtle)]">Star a wallet from the feed or leaderboard to track it here.</li>
        )}
        {list.map((a) => {
          const s = stats.get(a.toLowerCase())
          return (
            <li key={a} className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)]">
              <AddressButton address={a} onSelect={onSelect} active={selected?.toLowerCase() === a.toLowerCase()} />
              <span className="ml-auto flex items-center gap-3">
                {s ? (
                  <>
                    <InOutBar received={s.received} sent={s.sent} />
                    <span className="text-right">
                      <span className="num block text-[13px] font-semibold">
                        {sign}
                        {compactUsdc(s.volume)}
                      </span>
                      <span className="block text-[10px] text-[var(--subtle)]">seen {timeAgo(s.lastTs, now)} ago</span>
                    </span>
                  </>
                ) : (
                  <span className="text-[11px] text-[var(--subtle)]">No activity in window</span>
                )}
              </span>
              <button
                onClick={() => onRemove(a)}
                aria-label="Remove from following"
                className="grid h-7 w-7 place-items-center rounded text-[var(--subtle)] hover:text-[var(--danger)]"
              >
                <X size={14} />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
