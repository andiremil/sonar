import { useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { MarketsTable } from '@/components/MarketsTable'
import { TableTabs, type MarketTab } from '@/components/TableTabs'
import { TradersTable } from '@/components/TradersTable'
import { WalletSwapsPanel } from '@/components/WalletSwapsPanel'
import { SwapAlertsMenu } from '@/components/SwapAlertsMenu'
import { SwapFeed } from '@/components/SwapFeed'
import { TokenPanel } from '@/components/TokenPanel'
import { Sparkline } from '@/components/Sparkline'
import { RollingNumber } from '@/components/RollingNumber'
import { usePolling } from '@/hooks/usePolling'
import { useSwapAlerts } from '@/hooks/useSwapAlerts'
import { compactNumber } from '@/lib/format'
import { formatSpan } from '@/lib/series'
import { SWAP_RANGES, type RecentSwap, type SwapSummary, type SwapsStatus } from '@/lib/swaps'
import type { Theme } from '@/hooks/useTheme'
import type { AppView } from '@/lib/view'

interface Props {
  view: AppView
  onViewChange: (v: AppView) => void
  theme: Theme
  onToggleTheme: () => void
  status: SwapsStatus | null
}

export function MarketsPage({ view, onViewChange, theme, onToggleTheme, status }: Props) {
  const [range, setRange] = useState<number>(3600)
  const [token, setTokenState] = useState<string | null>(null)
  const [wallet, setWalletState] = useState<string | null>(null)
  const [tab, setTab] = useState<MarketTab>('tokens')
  const [showFakes, setShowFakes] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  // the right-hand panel shows one thing at a time: a token or a wallet
  const setToken = (t: string | null) => {
    setTokenState(t)
    if (t) setWalletState(null)
  }
  const setWallet = (w: string | null) => {
    setWalletState(w)
    if (w) setTokenState(null)
  }

  // on small screens the details sit below the table, so bring them into view
  useEffect(() => {
    if ((token || wallet) && window.matchMedia('(max-width: 1023px)').matches) {
      panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [token, wallet])

  const summary = usePolling<SwapSummary>(`/api/swaps/summary?range=${range}`, 4000)
  const recent = usePolling<{ swaps: RecentSwap[] }>(`/api/swaps/recent?limit=100${showFakes ? '&fakes=1' : ''}`, 3000)

  const data = summary.data
  const alerts = useSwapAlerts(recent.data?.swaps ?? [], data?.markets ?? [], setToken)
  const warming = summary.status === 'warming' || (status !== null && !status.ready)
  const loading = !data
  const rangeLabel = SWAP_RANGES.find((r) => r.seconds === range)?.label ?? ''
  const partial = data && data.coveredSeconds < data.rangeSeconds - 120

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <Header view={view} onViewChange={onViewChange} swapsAvailable theme={theme} onToggleTheme={onToggleTheme} />
      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-3 p-3">
        <div className="flex shrink-0 items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--muted)]">
          <ShieldCheck size={15} className="mt-px shrink-0 text-[var(--accent)]" aria-hidden />
          <p>
            <span className="font-semibold text-[var(--ink)]">Arc mainnet, read-only.</span> Sonar only reads swap events from Uniswap v4 and
            never sends transactions here.
            <span className="hidden sm:inline">
              {' '}
              Volume counts pools paired with USDC. Token names come from the token contracts and can be fake, so check the address
              before trusting one.
            </span>
            {status?.source === 'browser' && (
              <span className="block pt-1">
                No data server is connected, so your browser reads the chain directly. It keeps about the last hour and fills in newly
                created pools in the background.
              </span>
            )}
          </p>
        </div>

        <section aria-label="Swap stats" className="card shrink-0 overflow-hidden">
          <div className="scroll-thin flex items-center gap-x-6 overflow-x-auto px-3 py-2">
            <Stat
              label="v4 swap volume"
              hint={`Uniswap v4 swaps in pools paired with USDC over the last ${rangeLabel}, without lookalike tokens. It is not all trading on Arc.`}
              loading={loading}
            >
              {data && <RollingNumber value={data.totals.volume} format={(v) => `$${compactNumber(v)}`} />}
            </Stat>
            <Stat label="Swaps" loading={loading}>
              {data && <RollingNumber value={data.totals.swaps} format={(v) => Math.round(v).toLocaleString()} />}
            </Stat>
            <Stat label="Tokens traded" loading={loading}>
              {data && <RollingNumber value={data.totals.tokens} format={(v) => Math.round(v).toLocaleString()} />}
            </Stat>
            <div className="ml-auto flex shrink-0 items-center gap-3">
              <SwapAlertsMenu settings={alerts.settings} onChange={alerts.update} />
              <div className="flex items-center gap-0.5 rounded-lg bg-[var(--surface-muted)] p-0.5" role="tablist" aria-label="Time range">
                {SWAP_RANGES.map((r) => (
                  <button
                    key={r.label}
                    role="tab"
                    aria-selected={range === r.seconds}
                    onClick={() => setRange(r.seconds)}
                    className={`h-7 rounded-md px-2.5 text-xs font-medium transition-colors ${
                      range === r.seconds ? 'bg-[var(--surface-strong)] text-[var(--accent)]' : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                <span className={`h-2 w-2 rounded-full ${warming ? 'bg-[var(--subtle)]' : 'bg-[var(--success)] animate-pulse'}`} />
                {warming ? 'Indexing' : 'Live'}
                <span className="num text-[var(--subtle)]">#{(data?.head ?? status?.head ?? 0) || '–'}</span>
              </div>
            </div>
          </div>
          <div className="border-t border-[var(--border)] px-3 pb-2 pt-1.5">
            {data ? (
              <Sparkline
                values={data.series.values}
                height={48}
                ariaLabel={`USDC swap volume over the last ${rangeLabel}`}
                format={(v) => `$${compactNumber(v)}`}
              />
            ) : (
              <div className="h-12 animate-pulse rounded-md bg-[var(--surface-muted)]" />
            )}
            {partial && (
              <p className="mt-1 text-[11px] text-[var(--subtle)]">
                Covers {formatSpan(data.coveredSeconds)} of {rangeLabel} so far
                {status?.swapsBlocksRemaining ? `, ${status.swapsBlocksRemaining.toLocaleString()} blocks left to backfill` : ''}.
              </p>
            )}
            {data && data.totals.fewWalletsVolume > 0 && (
              <p className="mt-1 text-[11px] text-[var(--subtle)]">
                ${compactNumber(data.totals.fewWalletsVolume)} of the total is in tokens traded by only a few wallets (flagged "Few wallets" or "Round trips").
              </p>
            )}
            {data && data.totals.fakeVolume > 0 && (
              <p className="mt-1 text-[11px] text-[var(--subtle)]">
                Totals leave out ${compactNumber(data.totals.fakeVolume)} traded in contracts that copy an official token's name.
              </p>
            )}
          </div>
        </section>

        {warming && !data ? (
          <div className="card grid flex-1 place-items-center p-8 text-center">
            <div className="max-w-sm">
              <p className="display text-lg font-semibold">Indexing Uniswap swaps</p>
              <p className="mt-2 text-sm text-[var(--subtle)]">
                Reading recent swaps and the pools they trade in.{' '}
                {status?.swapsBlocksRemaining ? `${status.swapsBlocksRemaining.toLocaleString()} blocks left to scan.` : ''}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_420px]">
            <div className="h-[560px] min-h-0 min-w-0 lg:h-full">
              {tab === 'tokens' ? (
                <MarketsTable
                  markets={data?.markets ?? []}
                  selected={token}
                  onSelect={setToken}
                  loading={loading}
                  showFakes={showFakes}
                  onShowFakes={setShowFakes}
                  tabs={<TableTabs value={tab} onChange={setTab} />}
                />
              ) : (
                <TradersTable rangeSeconds={range} selected={wallet} onSelect={setWallet} tabs={<TableTabs value={tab} onChange={setTab} />} />
              )}
            </div>
            {wallet ? (
              <div ref={panelRef} className="scroll-thin min-h-[640px] min-w-0 scroll-mt-3 lg:min-h-0 lg:overflow-y-auto">
                <WalletSwapsPanel
                  key={`${wallet}-${range}`}
                  address={wallet}
                  rangeSeconds={range}
                  rangeLabel={rangeLabel}
                  onClose={() => setWallet(null)}
                  onOpenToken={(t) => {
                    setTab('tokens')
                    setToken(t)
                  }}
                />
              </div>
            ) : token ? (
              <div ref={panelRef} className="scroll-thin min-h-[640px] min-w-0 scroll-mt-3 lg:min-h-0 lg:overflow-y-auto">
                <TokenPanel key={`${token}-${range}`} token={token} rangeSeconds={range} rangeLabel={rangeLabel} onClose={() => setToken(null)} />
              </div>
            ) : (
              <SwapFeed
                className="h-[480px] lg:h-auto"
                swaps={recent.data?.swaps ?? []}
                filterSymbol={null}
                loading={!recent.data}
              />
            )}
          </div>
        )}
        <Footer variant="swaps" />
      </main>
    </div>
  )
}

function Stat({ label, hint, loading, children }: { label: string; hint?: string; loading: boolean; children: React.ReactNode }) {
  return (
    <div className="flex shrink-0 items-baseline gap-2" title={hint}>
      <span className="th">{label}</span>
      <span className="num text-[15px] font-semibold">{loading ? '…' : children}</span>
    </div>
  )
}

