import { ExternalLink } from 'lucide-react'
import { compactNumber, timeAgo } from '@/lib/format'
import { formatPrice, safeSymbol, type RecentSwap } from '@/lib/swaps'
import { useNow } from '@/hooks/useNow'
import { buildTxExplorerUrl } from '@/onchain-facts'

const MAINNET = 5042
const GRID = 'grid grid-cols-[40px_44px_minmax(0,1fr)_84px_22px] items-center gap-2'

interface Props {
  swaps: RecentSwap[]
  filterSymbol: string | null
  loading: boolean
  className?: string
}

export function SwapFeed({ swaps, filterSymbol, loading, className = '' }: Props) {
  const now = useNow()
  return (
    <section className={`card flex min-h-0 flex-col overflow-hidden ${className}`} aria-label="Live swaps">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <h2 className="display text-sm font-semibold">Live swaps</h2>
        {filterSymbol && <span className="rounded bg-[var(--surface-strong)] px-1.5 text-[11px] text-[var(--accent)]">{safeSymbol(filterSymbol)}</span>}
      </div>
      <div className={`${GRID} th shrink-0 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5`}>
        <span>Age</span>
        <span>Side</span>
        <span>Token / price</span>
        <span className="text-right">USDC</span>
        <span />
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {loading &&
          Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="m-2 h-7 animate-pulse rounded bg-[var(--surface-muted)]" />
          ))}
        {!loading && swaps.length === 0 && (
          <p className="p-8 text-center text-sm text-[var(--subtle)]">No recent swaps{filterSymbol ? ' for this token' : ''}.</p>
        )}
        {swaps.map((s) => (
          <div key={s.id} className={`${GRID} border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)]`}>
            <span className="num text-xs text-[var(--subtle)]">{timeAgo(s.t, now)}</span>
            <span className={`text-xs font-semibold uppercase ${s.side === 'buy' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
              {s.side}
            </span>
            <span className="min-w-0">
              <span className="block truncate">{safeSymbol(s.symbol)}</span>
              <span className="num block text-[10px] text-[var(--subtle)]">${formatPrice(s.price)}</span>
            </span>
            <span className={`num text-right font-semibold ${s.side === 'buy' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>
              ${compactNumber(s.usdc)}
            </span>
            <a
              href={buildTxExplorerUrl(MAINNET, s.hash)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View transaction on explorer"
              className="grid h-6 w-6 place-items-center rounded text-[var(--subtle)] hover:text-[var(--accent)]"
            >
              <ExternalLink size={13} />
            </a>
          </div>
        ))}
      </div>
    </section>
  )
}
