import { useMemo, useState } from 'react'
import { ChevronRight, ExternalLink, History, Loader2, Pause, Play, Search } from 'lucide-react'
import { ARC } from '@/lib/chain'
import type { FlowApi } from '@/hooks/useTokenFlow'
import type { FlowTransfer } from '@/lib/stats'
import { AddressButton } from '@/components/AddressButton'
import { useLabels } from '@/context/labels-context'
import { useNow } from '@/hooks/useNow'
import { compactUsdc, timeAgo } from '@/lib/format'
import { currencySign } from '@/lib/tokens'
import { buildTxExplorerUrl } from '@/onchain-facts'
import { parseUsdc } from '@/onchain-money'

const FILTERS = [
  { label: 'All', min: '0' },
  { label: '10+', min: '10' },
  { label: '100+', min: '100' },
  { label: '1K+', min: '1000' },
  { label: '10K+', min: '10000' },
] as const

const DIRECTIONS = [
  { id: 'any', label: 'Any' },
  { id: 'from', label: 'From' },
  { id: 'to', label: 'To' },
] as const

type Direction = (typeof DIRECTIONS)[number]['id']

const ROW_GRID = 'grid grid-cols-[48px_minmax(0,1fr)_84px_22px] items-center gap-2 md:grid-cols-[52px_minmax(0,1fr)_minmax(0,1fr)_96px_24px]'
const BLOCK_SECONDS = 0.5 // observed average block time on Arc, used only to describe how far back a window reaches

/** One row of the feed: every transfer of a single transaction, shown as one entry. */
interface Entry {
  hash: string
  primary: FlowTransfer
  /** all transfers the transaction contains, largest first */
  legs: FlowTransfer[]
}

interface Props {
  flow: FlowApi
  symbol: string
  selected: string | null
  onSelect: (address: string) => void
}

export function FlowFeed({ flow, symbol, selected, onSelect }: Props) {
  const { getLabel } = useLabels()
  const sign = currencySign(symbol)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['min']>('10')
  const [query, setQuery] = useState('')
  const [direction, setDirection] = useState<Direction>('any')
  const [frozen, setFrozen] = useState<FlowTransfer[] | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const now = useNow()

  const source = frozen ?? flow.transfers
  const q = query.trim().toLowerCase()
  const sel = selected?.toLowerCase() ?? null
  const min = parseUsdc(filter)

  const entries = useMemo(() => {
    const matches = (a: string) => a.toLowerCase().includes(q) || (getLabel(a)?.toLowerCase().includes(q) ?? false)
    // every non-zero transfer of each transaction, so a grouped entry can show all of its legs
    const byHash = new Map<string, FlowTransfer[]>()
    for (const t of source) {
      if (t.value === 0n) continue
      const list = byHash.get(t.hash)
      if (list) list.push(t)
      else byHash.set(t.hash, [t])
    }
    const out: Entry[] = []
    const done = new Set<string>()
    for (const t of source) {
      if (done.has(t.hash) || t.value < min || t.value === 0n) continue
      if (q) {
        const ok = direction === 'from' ? matches(t.from) : direction === 'to' ? matches(t.to) : matches(t.from) || matches(t.to)
        if (!ok) continue
      }
      done.add(t.hash)
      const all = byHash.get(t.hash) ?? [t]
      const legs = [...all].sort((a, b) => (a.value === b.value ? 0 : a.value > b.value ? -1 : 1))
      // the entry shows the largest leg that passes the filters
      const passing = legs.filter((l) => {
        if (l.value < min) return false
        if (!q) return true
        return direction === 'from' ? matches(l.from) : direction === 'to' ? matches(l.to) : matches(l.from) || matches(l.to)
      })
      out.push({ hash: t.hash, primary: passing[0] ?? t, legs })
      if (out.length >= 150) break
    }
    return out
  }, [source, min, q, direction, getLabel])

  const big = parseUsdc('10000')
  const mid = parseUsdc('1000')
  const pendingNew = frozen ? Math.max(0, flow.transfers.length - frozen.length) : 0
  // skeleton only until the first slice of blocks has been read, after that the list is data or an explanation
  const loading = !flow.firstLoadDone && flow.transfers.length === 0 && flow.status !== 'error'

  const windowMinutes =
    flow.head !== null && flow.startBlock !== null ? Math.max(1, Math.round((Number(flow.head - flow.startBlock) * BLOCK_SECONDS) / 60)) : null
  const lastAbove = useMemo(() => {
    let best: FlowTransfer | null = null
    for (const t of flow.transfers) if (t.value >= min && t.value > 0n && (!best || t.ts > best.ts)) best = t
    return best
  }, [flow.transfers, min])

  const toggle = (hash: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(hash)) next.delete(hash)
      else next.add(hash)
      return next
    })

  const lookFurther = flow.canLoadOlder || flow.loadingOlder ? (
    <button
      onClick={() => void flow.loadOlder()}
      disabled={flow.loadingOlder}
      className="mt-3 inline-flex h-9 items-center justify-center gap-2 rounded-md border border-[var(--border-strong)] px-3 text-xs text-[var(--ink-2)] transition-colors hover:text-[var(--accent)] disabled:opacity-60"
    >
      {flow.loadingOlder ? <Loader2 size={14} className="animate-spin" /> : <History size={14} />}
      {flow.loadingOlder ? 'Looking further back…' : 'Look further back (4,000 blocks)'}
    </button>
  ) : null

  return (
    <section className="card flex h-full min-h-0 flex-col overflow-hidden" aria-label={`Live ${symbol} transfers`}>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border)] px-3 pt-2">
        <h2 className="display pb-2 text-sm font-semibold">Live flow</h2>
        <div className="flex items-center gap-1" role="tablist" aria-label="Minimum size">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              role="tab"
              aria-selected={filter === f.min}
              onClick={() => setFilter(f.min)}
              className={`-mb-px h-8 border-b-2 px-2 text-xs font-medium transition-colors ${
                filter === f.min
                  ? 'border-[var(--accent)] text-[var(--accent)]'
                  : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {f.min === '0' ? f.label : `${sign}${f.label}`}
            </button>
          ))}
        </div>

        <div className="mb-2 ml-auto flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Filter by address or label</span>
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--subtle)]" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter address / label"
              spellCheck={false}
              className="h-8 w-44 rounded-md border border-[var(--border)] bg-[var(--surface-muted)] pl-7 pr-2 text-xs outline-none placeholder:text-[var(--subtle)] focus:border-[var(--accent)]"
            />
          </label>
          <div className="flex gap-0.5 rounded-md bg-[var(--surface-muted)] p-0.5" role="tablist" aria-label="Direction">
            {DIRECTIONS.map((d) => (
              <button
                key={d.id}
                role="tab"
                aria-selected={direction === d.id}
                onClick={() => setDirection(d.id)}
                className={`h-7 rounded px-2 text-xs transition-colors ${
                  direction === d.id ? 'bg-[var(--surface-strong)] text-[var(--ink)]' : 'text-[var(--subtle)] hover:text-[var(--ink)]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setFrozen(frozen ? null : flow.transfers)}
            aria-pressed={frozen !== null}
            aria-label={frozen ? 'Resume live feed' : 'Pause live feed'}
            className="flex h-8 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 text-xs text-[var(--ink-2)] hover:text-[var(--accent)]"
          >
            {frozen ? <Play size={12} /> : <Pause size={12} />}
            {frozen ? (pendingNew > 0 ? `Resume (${pendingNew})` : 'Resume') : 'Pause'}
          </button>
        </div>
      </div>

      <div className={`${ROW_GRID} th shrink-0 border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5`}>
        <span>Age</span>
        <span className="md:hidden">From → To</span>
        <span className="hidden md:block">From</span>
        <span className="hidden md:block">To</span>
        <span className="text-right">Amount</span>
        <span />
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {loading && <SkeletonRows />}

        {!loading && entries.length === 0 && (
          <div className="mx-auto max-w-md p-8 text-center">
            {flow.status === 'error' && flow.transfers.length === 0 ? (
              <p className="text-sm text-[var(--subtle)]">Can't reach Arc right now. Retrying…</p>
            ) : flow.transfers.length === 0 ? (
              <>
                <p className="text-sm font-medium text-[var(--ink-2)]">
                  No {symbol} transfers in {flow.scanning ? 'the blocks read so far' : windowMinutes ? `the last ${windowMinutes} minutes` : 'this window'}.
                </p>
                <p className="mt-1.5 text-xs text-[var(--subtle)]">
                  {flow.scanning
                    ? 'Still reading recent blocks.'
                    : `Nothing has moved in the part of the chain Sonar has read. New ${symbol} transfers appear here the moment they happen.`}
                </p>
                {lookFurther}
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-[var(--ink-2)]">
                  {q ? 'No transfers match these filters.' : `No ${symbol} transfers of ${min > 0n ? `${sign}${filter}` : 'any size'} or more in this window.`}
                </p>
                <p className="mt-1.5 text-xs text-[var(--subtle)]">
                  {lastAbove
                    ? `The latest one at this size was ${timeAgo(lastAbove.ts, now)} ago (${sign}${compactUsdc(lastAbove.value)}).`
                    : `None at this size in the last ${windowMinutes ?? 'few'} minutes that Sonar has read.`}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {min > 0n && (
                    <button
                      onClick={() => setFilter('0')}
                      className="mt-3 inline-flex h-9 items-center rounded-md border border-[var(--border-strong)] px-3 text-xs text-[var(--ink-2)] hover:text-[var(--accent)]"
                    >
                      Show all sizes
                    </button>
                  )}
                  {lookFurther}
                </div>
              </>
            )}
          </div>
        )}

        {entries.map((e) => {
          const t = e.primary
          const count = e.legs.length
          const grouped = count > 1
          const isOpen = open.has(e.hash)
          const toSel = sel !== null && t.to.toLowerCase() === sel
          const fromSel = sel !== null && t.from.toLowerCase() === sel
          const tone = toSel
            ? 'text-[var(--success)]'
            : fromSel
              ? 'text-[var(--danger)]'
              : t.value >= big
                ? 'text-[var(--accent)]'
                : t.value >= mid
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--muted)]'
          const fresh = e.legs.some((l) => flow.freshIds.has(l.id))
          const chip = grouped ? (
            <span
              title={`${count} transfers in this transaction`}
              className="num shrink-0 rounded bg-[var(--surface-strong)] px-1.5 py-px text-[10px] text-[var(--muted)]"
            >
              {count} transfers
            </span>
          ) : null
          return (
            <div key={e.hash} className={fresh ? 'row-new' : ''}>
              <div
                className={`${ROW_GRID} border-b border-[var(--border)] px-3 py-1.5 text-[13px] hover:bg-[var(--surface-muted)] ${
                  t.value >= big ? 'shadow-[inset_2px_0_0_var(--accent)]' : ''
                }`}
              >
                {grouped ? (
                  <button
                    onClick={() => toggle(e.hash)}
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Hide' : 'Show'} the ${count} transfers in this transaction`}
                    className="num flex items-center gap-0.5 text-left text-xs text-[var(--subtle)] hover:text-[var(--ink)]"
                  >
                    <ChevronRight size={12} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden />
                    {timeAgo(t.ts, now)}
                  </button>
                ) : (
                  <span className="num text-xs text-[var(--subtle)]">{timeAgo(t.ts, now)}</span>
                )}
                <span className="flex min-w-0 items-center gap-1 md:hidden">
                  <AddressButton address={t.from} onSelect={onSelect} active={fromSel} />
                  <span className="text-[var(--subtle)]">→</span>
                  <AddressButton address={t.to} onSelect={onSelect} active={toSel} />
                </span>
                <span className="hidden min-w-0 md:block">
                  <AddressButton address={t.from} onSelect={onSelect} active={fromSel} />
                </span>
                <span className="hidden min-w-0 items-center gap-1.5 md:flex">
                  <AddressButton address={t.to} onSelect={onSelect} active={toSel} />
                  {chip}
                </span>
                <span className={`num text-right font-semibold ${tone}`}>
                  {sign}
                  {compactUsdc(t.value)}
                </span>
                <a
                  href={buildTxExplorerUrl(ARC.id, e.hash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="View transaction on explorer"
                  className="grid h-6 w-6 place-items-center rounded text-[var(--subtle)] hover:text-[var(--accent)]"
                >
                  <ExternalLink size={13} />
                </a>
              </div>
              {grouped && !isOpen && <div className="border-b border-[var(--border)] px-3 pb-1 md:hidden">{chip}</div>}
              {grouped && isOpen && (
                <ul className="border-b border-[var(--border)] bg-[var(--surface-muted)]" aria-label={`Transfers in transaction ${e.hash}`}>
                  {e.legs.map((l, i) => (
                    <li key={l.id} className={`${ROW_GRID} px-3 py-1 text-[12px]`}>
                      <span className="num pl-3.5 text-[11px] text-[var(--subtle)]">{i + 1}</span>
                      <span className="flex min-w-0 items-center gap-1 md:hidden">
                        <AddressButton address={l.from} onSelect={onSelect} />
                        <span className="text-[var(--subtle)]">→</span>
                        <AddressButton address={l.to} onSelect={onSelect} />
                      </span>
                      <span className="hidden min-w-0 md:block">
                        <AddressButton address={l.from} onSelect={onSelect} />
                      </span>
                      <span className="hidden min-w-0 md:block">
                        <AddressButton address={l.to} onSelect={onSelect} />
                      </span>
                      <span className="num text-right text-[var(--muted)]">
                        {sign}
                        {compactUsdc(l.value)}
                      </span>
                      <span />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}

        {!loading && entries.length > 0 && (
          <div className="p-3">
            {flow.canLoadOlder || flow.loadingOlder ? (
              <button
                onClick={() => void flow.loadOlder()}
                disabled={flow.loadingOlder}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border-strong)] text-xs text-[var(--ink-2)] transition-colors hover:text-[var(--accent)] disabled:opacity-60"
              >
                {flow.loadingOlder ? <Loader2 size={14} className="animate-spin" /> : <History size={14} />}
                {flow.loadingOlder ? 'Loading older blocks…' : 'Load older history (4,000 blocks)'}
              </button>
            ) : (
              <p className="text-center text-xs text-[var(--subtle)]">Reached the maximum history window for this session.</p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function SkeletonRows() {
  return (
    <div className="space-y-1 p-3">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i} className="h-7 animate-pulse rounded bg-[var(--surface-muted)]" />
      ))}
    </div>
  )
}
