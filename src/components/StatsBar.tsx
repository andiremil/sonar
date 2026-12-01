import { useMemo } from 'react'
import type { FlowApi } from '@/hooks/useTokenFlow'
import type { HistoryState } from '@/hooks/useHistory'
import { aggregateWallets } from '@/lib/stats'
import { compactNumber } from '@/lib/format'
import { formatSpan, volumeSeries } from '@/lib/series'
import { currencySign } from '@/lib/tokens'
import { USDC_DECIMALS } from '@/onchain-facts'
import { RollingNumber } from '@/components/RollingNumber'
import { Sparkline } from '@/components/Sparkline'

export const RANGES = [
  { seconds: 0, label: 'Live' },
  { seconds: 3600, label: '1h' },
  { seconds: 10800, label: '3h' },
  { seconds: 21600, label: '6h' },
] as const

interface Props {
  flow: FlowApi
  symbol: string
  range: number
  onRangeChange: (seconds: number) => void
  history: HistoryState
}

export function StatsBar({ flow, symbol, range, onRangeChange, history }: Props) {
  const sign = currencySign(symbol)
  const { volume, wallets, series } = useMemo(() => {
    let v = 0n
    for (const t of flow.transfers) v += t.value
    return {
      volume: Number(v) / 10 ** USDC_DECIMALS,
      wallets: aggregateWallets(flow.transfers).length,
      series: volumeSeries(flow.transfers),
    }
  }, [flow.transfers])

  const hist = range > 0 && history.data?.rangeSeconds === range ? history.data : null
  const histPending = range > 0 && !hist
  // numbers show as soon as the first slice of blocks is read, and fill in as more history arrives
  const loading = histPending || (!flow.firstLoadDone && flow.transfers.length === 0)
  const lag = flow.head !== null && flow.scannedTo !== null ? flow.head - flow.scannedTo : null

  const shownSeries = hist ? hist.series : series
  const rangeLabel = RANGES.find((r) => r.seconds === range)?.label ?? ''
  const spanText = hist ? rangeLabel : flow.transfers.length > 1 ? formatSpan(series.end - series.start) : '–'
  const shownVolume = hist ? hist.totals.volume : volume
  const shownCount = hist ? hist.totals.count : flow.transfers.length
  const shownWallets = hist ? hist.totals.wallets : wallets

  const partial =
    hist && hist.coveredSeconds < hist.rangeSeconds - 120
      ? `Indexer covers ${formatSpan(hist.coveredSeconds)} so far${
          hist.blocksRemaining > 0 ? `, ${hist.blocksRemaining.toLocaleString()} blocks left to backfill` : ''
        }`
      : null

  const statusLabel =
    flow.status === 'loading'
      ? flow.head !== null
        ? 'Syncing'
        : 'Connecting'
      : flow.status === 'error'
        ? 'RPC issue, retrying'
        : flow.realtime
          ? 'Real time'
          : lag && lag > 0n
            ? `${lag.toString()} blocks behind`
            : 'Live'

  const items = [
    {
      label: `${symbol} volume`,
      value: loading ? '…' : <RollingNumber value={shownVolume} format={(v) => `${sign}${compactNumber(v)}`} />,
    },
    {
      label: 'Transfers',
      value: loading ? '…' : <RollingNumber value={shownCount} format={(v) => Math.round(v).toLocaleString()} />,
    },
    {
      label: 'Wallets',
      value: loading ? '…' : <RollingNumber value={shownWallets} format={(v) => Math.round(v).toLocaleString()} />,
    },
    { label: 'Window', value: spanText },
  ]

  return (
    <section aria-label="Network stats" className="card overflow-hidden">
      <div className="scroll-thin flex items-center gap-x-6 overflow-x-auto px-3 py-2">
        {items.map((it) => (
          <div key={it.label} className="flex shrink-0 items-baseline gap-2">
            <span className="th">{it.label}</span>
            <span className="num text-[15px] font-semibold">{it.value}</span>
          </div>
        ))}

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {history.available && (
            <div className="flex items-center gap-0.5 rounded-lg bg-[var(--surface-muted)] p-0.5" role="tablist" aria-label="Time range">
              {RANGES.map((r) => (
                <button
                  key={r.label}
                  role="tab"
                  aria-selected={range === r.seconds}
                  onClick={() => onRangeChange(r.seconds)}
                  className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                    range === r.seconds ? 'bg-[var(--surface-strong)] text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <span
              className={`h-2 w-2 rounded-full ${
                flow.status === 'live' ? `bg-[var(--success)] ${flow.realtime ? 'animate-pulse' : ''}` : flow.status === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--subtle)]'
              }`}
            />
            {statusLabel}
            <span className="num text-[var(--subtle)]">#{flow.head?.toString() ?? '–'}</span>
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--border)] px-3 pb-2 pt-1.5">
        {!histPending && (hist || flow.transfers.length > 1) ? (
          <Sparkline
            values={shownSeries.values}
            height={52}
            ariaLabel={`${symbol} transfer volume over time`}
            format={(v) => `${sign}${compactNumber(v)}`}
          />
        ) : flow.firstLoadDone && !histPending ? (
          <p className="flex h-[52px] items-center justify-center rounded-md bg-[var(--surface-muted)] text-xs text-[var(--subtle)]">
            Not enough {symbol} transfers in this window to draw a chart yet.
          </p>
        ) : (
          <div className="h-[52px] animate-pulse rounded-md bg-[var(--surface-muted)]" />
        )}
        {flow.scanning && !hist && <p className="mt-1 text-[11px] text-[var(--subtle)]">Filling in the rest of the recent window…</p>}
        {partial && <p className="mt-1 text-[11px] text-[var(--subtle)]">{partial}</p>}
        {flow.status === 'error' && flow.error && <p className="mt-1 text-[11px] text-[var(--danger)]">{flow.error.slice(0, 140)}</p>}
      </div>
    </section>
  )
}
