import { useMemo, useState, type ReactNode } from 'react'
import { ExternalLink, Search } from 'lucide-react'
import { useNow } from '@/hooks/useNow'
import { compactNumber } from '@/lib/format'
import { FewWalletsBadge, LowLiquidityBadge, TrustBadge } from '@/components/TrustBadge'
import { changeLabel, priceLabel, safeSymbol, type SwapMarket } from '@/lib/swaps'
import { buildAddressExplorerUrl } from '@/onchain-facts'

const MAINNET = 5042
const DAY = 24 * 3600

type SortKey = 'volume' | 'gainers' | 'losers' | 'new'
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'volume', label: 'Volume' },
  { id: 'gainers', label: 'Gainers' },
  { id: 'losers', label: 'Losers' },
  { id: 'new', label: 'New' },
]
const GRID =
  'grid grid-cols-[minmax(0,1fr)_92px_52px_62px_18px] items-center gap-1.5 md:grid-cols-[minmax(0,1.3fr)_96px_72px_92px_52px_60px_88px_24px] md:gap-2'

interface Props {
  markets: SwapMarket[]
  selected: string | null
  onSelect: (token: string | null) => void
  loading: boolean
  showFakes: boolean
  onShowFakes: (v: boolean) => void
  /** replaces the heading, so the page can offer a Tokens / Traders switch */
  tabs?: ReactNode
}

/** Likely fakes and tokens with no believable price stay out of the table unless the reader asks for them. */
function isHidden(m: SwapMarket) {
  return m.trust === 'fake' || (m.trust !== 'official' && m.quality !== 'ok')
}

export function MarketsTable({ markets: all, selected, onSelect, loading, showFakes, onShowFakes, tabs }: Props) {
  const hiddenCount = all.filter(isHidden).length
  const [sort, setSort] = useState<SortKey>('volume')
  const [query, setQuery] = useState('')
  const now = useNow(30000) / 1000

  const markets = useMemo(() => {
    let list = showFakes ? all : all.filter((m) => !isHidden(m))
    const q = query.trim().toLowerCase()
    if (q) list = list.filter((m) => safeSymbol(m.symbol).toLowerCase().includes(q) || m.token.includes(q))
    if (sort === 'gainers') {
      list = list.filter((m) => m.changePct !== null && m.changePct > 0).sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
    } else if (sort === 'losers') {
      list = list.filter((m) => m.changePct !== null && m.changePct < 0).sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0))
    } else if (sort === 'new') {
      list = list.filter((m) => m.createdT !== null).sort((a, b) => (b.createdT ?? 0) - (a.createdT ?? 0))
    }
    return list
  }, [all, showFakes, query, sort])

  return (
    <section className="card flex h-full min-h-0 min-w-0 flex-col overflow-hidden" aria-label="Tokens by swap volume">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[var(--border)] px-3 py-2">
        {tabs ?? <h2 className="display text-sm font-semibold">Tokens</h2>}
        <span className="hidden text-[11px] text-[var(--subtle)] sm:inline">USDC pairs on Uniswap v4, ranked by volume</span>
        {hiddenCount > 0 && (
          <label
            className="ml-auto flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-[var(--muted)]"
            title="Hidden by default: likely fakes, and tokens with no believable price"
          >
            <input
              type="checkbox"
              checked={showFakes}
              onChange={(e) => onShowFakes(e.target.checked)}
              className="h-3 w-3 accent-[var(--accent)]"
            />
            Show {hiddenCount} hidden
          </label>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-1.5">
        <div className="flex gap-0.5" role="tablist" aria-label="Sort tokens">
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
          <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--subtle)]" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or address"
            aria-label="Search tokens"
            className="h-7 w-full rounded-md border border-[var(--border)] bg-[var(--surface-muted)] pl-7 pr-2 text-xs outline-none placeholder:text-[var(--subtle)] focus:border-[var(--border-strong)]"
          />
        </label>
      </div>

      <div className={`${GRID} th shrink-0 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5`}>
        <span>Token</span>
        <span className="text-right">Price</span>
        <span className="text-right">Change</span>
        <span className="text-right">Volume</span>
        <span className="hidden text-right md:block">Swaps</span>
        <span className="hidden text-right md:block">Wallets</span>
        <span className="hidden text-center md:block">Buy / sell</span>
        <span />
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {loading &&
          Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="m-2 h-7 animate-pulse rounded bg-[var(--surface-muted)]" />
          ))}
        {!loading && markets.length === 0 && (
          <p className="p-8 text-center text-sm text-[var(--subtle)]">
            {query || sort !== 'volume' ? 'No tokens match this view in the current window.' : 'No USDC-paired swaps in this window yet.'}
          </p>
        )}
        {markets.map((m) => {
          const total = m.buyVolume + m.sellVolume
          const buyPct = total > 0 ? (m.buyVolume / total) * 100 : 50
          const up = m.changePct !== null && m.changePct > 0
          const down = m.changePct !== null && m.changePct < 0
          return (
            <div
              key={m.token}
              onClick={() => onSelect(selected === m.token ? null : m.token)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(selected === m.token ? null : m.token)
                }
              }}
              aria-pressed={selected === m.token}
              className={`${GRID} cursor-pointer border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)] ${
                selected === m.token ? 'bg-[var(--surface-muted)] shadow-[inset_2px_0_0_var(--accent)]' : ''
              } ${isHidden(m) ? 'opacity-60' : ''}`}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1">
                  <span className="truncate font-semibold">{safeSymbol(m.symbol)}</span>
                  <TrustBadge trust={m.trust} />
                  {m.quality !== 'ok' && m.trust !== 'official' && <LowLiquidityBadge quality={m.quality} />}
                  {m.flag && <FewWalletsBadge flag={m.flag} topShare={m.topShare} />}
                  {m.createdT !== null && now - m.createdT < DAY && (
                    <span
                      title="The first pool for this token was created in the last 24 hours"
                      className="shrink-0 rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--accent)]"
                    >
                      New
                    </span>
                  )}
                </span>
                <span className="num block truncate text-[10px] text-[var(--subtle)]">
                  {m.token.slice(0, 6)}…{m.token.slice(-4)}
                  {m.pools > 1 ? ` · ${m.pools} pools` : ''}
                </span>
              </span>
              <span
                className="num text-right text-[12px] md:text-[13px]"
                title={m.price === null ? (m.quality === 'absurd-price' ? 'The latest quote is not believable, so no price is shown' : 'Not enough liquidity to quote a price') : undefined}
              >
                {priceLabel(m.price)}
              </span>
              <span
                className={`num text-right ${up ? 'text-[var(--success)]' : down ? 'text-[var(--danger)]' : 'text-[var(--subtle)]'}`}
              >
                {changeLabel(m.changePct)}
              </span>
              <span className="num text-right font-semibold">${compactNumber(m.volume)}</span>
              <span className="num hidden text-right text-[var(--muted)] md:block">{m.swaps.toLocaleString()}</span>
              <span
                className={`num hidden text-right md:block ${m.flag ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}
                title={m.coverage < 0.6 ? 'Still looking up the wallets behind these swaps' : `${m.traders} different wallets sent these swaps`}
              >
                {m.coverage < 0.6 ? '–' : m.traders.toLocaleString()}
              </span>
              <span className="hidden md:block">
                <span
                  className="block h-1 overflow-hidden rounded-full bg-[var(--danger)]"
                  role="img"
                  aria-label={`${m.buys} buys, ${m.sells} sells`}
                >
                  <span className="block h-full bg-[var(--success)]" style={{ width: `${buyPct}%` }} />
                </span>
                <span className="num mt-0.5 block text-center text-[10px] text-[var(--subtle)]">
                  {m.buys}/{m.sells}
                </span>
              </span>
              <a
                href={buildAddressExplorerUrl(MAINNET, m.token)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                aria-label="View token on explorer"
                className="grid h-6 w-6 place-items-center rounded text-[var(--subtle)] hover:text-[var(--accent)]"
              >
                <ExternalLink size={13} />
              </a>
            </div>
          )
        })}
      </div>
    </section>
  )
}
