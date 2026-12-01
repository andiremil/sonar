import { useMemo, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useNow } from '@/hooks/useNow'
import { usePolling } from '@/hooks/usePolling'
import { compactNumber, shortAddr, timeAgo } from '@/lib/format'
import type { TraderBoard, TraderRow } from '@/lib/swaps'

const MIN_CLOSED_FOR_PNL = 1
const SORTS = [
  { id: 'volume', label: 'Volume' },
  { id: 'pnl', label: 'Est. PnL' },
  { id: 'active', label: 'Most active' },
] as const
type SortKey = (typeof SORTS)[number]['id']

const GRID = 'grid grid-cols-[22px_minmax(0,1fr)_72px_80px_48px] items-center gap-x-1.5 md:grid-cols-[28px_minmax(0,1.3fr)_84px_92px_64px_72px_56px_64px] md:gap-x-2'

interface Props {
  rangeSeconds: number
  selected: string | null
  onSelect: (address: string | null) => void
  tabs: ReactNode
}

function Pnl({ row }: { row: TraderRow }) {
  if (row.closed < MIN_CLOSED_FOR_PNL) return <span className="text-[var(--subtle)]">–</span>
  const up = row.pnl > 0
  const down = row.pnl < 0
  return (
    <span className={up ? 'text-[var(--success)]' : down ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}>
      {up ? '+' : down ? '-' : ''}${compactNumber(Math.abs(row.pnl))}
    </span>
  )
}

export function TradersTable({ rangeSeconds, selected, onSelect, tabs }: Props) {
  const board = usePolling<TraderBoard>(`/api/swaps/traders?range=${rangeSeconds}`, 5000)
  const [sort, setSort] = useState<SortKey>('volume')
  const [query, setQuery] = useState('')
  const now = useNow()
  const data = board.data

  const rows = useMemo(() => {
    const list = [...(data?.traders ?? [])].filter((t) => query.trim() === '' || t.address.includes(query.trim().toLowerCase()))
    if (sort === 'pnl') return list.filter((t) => t.closed >= MIN_CLOSED_FOR_PNL).sort((a, b) => b.pnl - a.pnl)
    if (sort === 'active') return list.sort((a, b) => b.swaps - a.swaps)
    return list.sort((a, b) => b.volume - a.volume)
  }, [data, sort, query])

  const loading = !data
  const lowCoverage = data !== null && data.totals.coverage < 0.6

  return (
    <section className="card flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label="Top traders">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--border)] px-3 py-2">
        {tabs}
        <span className="hidden text-[11px] text-[var(--subtle)] sm:inline">
          {data ? `${data.totals.wallets.toLocaleString()} wallets swapped USDC pairs in this window` : 'Wallets that sent the swaps'}
        </span>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-1.5">
        <div className="flex gap-0.5" role="tablist" aria-label="Sort traders">
          {SORTS.map((o) => (
            <button
              key={o.id}
              role="tab"
              aria-selected={sort === o.id}
              onClick={() => setSort(o.id)}
              className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                sort === o.id ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <label className="relative ml-auto min-w-[140px] flex-1 sm:max-w-[220px]">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--subtle)]" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a wallet"
            aria-label="Find a wallet"
            className="num h-7 w-full rounded-md border border-[var(--border)] bg-transparent pl-7 pr-2 text-xs outline-none placeholder:text-[var(--subtle)] focus:border-[var(--accent)]"
          />
        </label>
      </div>

      <div className={`${GRID} th shrink-0 border-b border-[var(--border)] px-3 py-1.5`}>
        <span>#</span>
        <span>Wallet</span>
        <span className="text-right">Volume</span>
        <span className="text-right">Est. PnL</span>
        <span className="hidden text-right md:block">Wins</span>
        <span className="hidden text-right md:block">Buy / sell</span>
        <span className="hidden text-right md:block">Tokens</span>
        <span className="text-right">Last</span>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {loading &&
          Array.from({ length: 8 }).map((_, i) => <div key={i} className="mx-3 my-1.5 h-6 animate-pulse rounded bg-[var(--surface-muted)]" />)}
        {!loading && rows.length === 0 && (
          <p className="p-6 text-center text-sm text-[var(--subtle)]">
            {lowCoverage ? 'Still looking up who sent these swaps. This fills in within a few seconds.' : 'No wallets match.'}
          </p>
        )}
        {rows.map((t, i) => (
          <div
            key={t.address}
            role="button"
            tabIndex={0}
            aria-pressed={selected === t.address}
            onClick={() => onSelect(selected === t.address ? null : t.address)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(selected === t.address ? null : t.address)
              }
            }}
            className={`${GRID} cursor-pointer border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)] ${
              selected === t.address ? 'bg-[var(--surface-muted)] shadow-[inset_2px_0_0_var(--accent)]' : ''
            }`}
          >
            <span className="num text-xs text-[var(--subtle)]">{i + 1}</span>
            <span className="num truncate text-xs md:text-[13px]" title={t.address}>
              {shortAddr(t.address)}
            </span>
            <span className="num text-right">${compactNumber(t.volume)}</span>
            <span className="num text-right">
              <Pnl row={t} />
            </span>
            <span className="num hidden text-right text-[var(--muted)] md:block">{t.closed > 0 ? `${t.wins}/${t.closed}` : '–'}</span>
            <span className="num hidden text-right text-[var(--muted)] md:block">
              <span className="text-[var(--success)]">{t.buys}</span>/<span className="text-[var(--danger)]">{t.sells}</span>
            </span>
            <span className="num hidden text-right text-[var(--muted)] md:block">{t.tokens}</span>
            <span className="num text-right text-xs text-[var(--subtle)]">{timeAgo(t.lastT, now)}</span>
          </div>
        ))}
      </div>

      <p className="shrink-0 border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--subtle)]">
        Wallets are the senders of the swap transactions, so bots and relayers can appear here. Est. PnL counts only what a wallet both
        bought and sold in this window, at its average buy price.
      </p>
    </section>
  )
}
