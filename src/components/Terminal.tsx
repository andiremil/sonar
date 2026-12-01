import { Suspense, lazy, useCallback, useMemo, useState } from 'react'
import { Header } from '@/components/Header'
import { StatsBar } from '@/components/StatsBar'
import { FlowFeed } from '@/components/FlowFeed'
import { Leaderboard } from '@/components/Leaderboard'
import { Watchlist } from '@/components/Watchlist'
import { WalletDrawer } from '@/components/WalletDrawer'
import { useTokenFlow } from '@/hooks/useTokenFlow'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useAlerts } from '@/hooks/useAlerts'
import { useHistory } from '@/hooks/useHistory'
import { aggregateWallets } from '@/lib/stats'
import { isAddress40 } from '@/lib/format'
import type { FlowToken } from '@/lib/tokens'
import { TokenContext } from '@/context/token-context'
import type { Theme } from '@/hooks/useTheme'
import type { AppView } from '@/lib/view'

const WalletPanel = lazy(() => import('@/components/WalletPanel').then((m) => ({ default: m.WalletPanel })))

interface Props {
  token: FlowToken
  onTokenChange: (symbol: string) => void
  theme: Theme
  onToggleTheme: () => void
  view: AppView
  onViewChange: (view: AppView) => void
  swapsAvailable: boolean
}

function walletFromUrl(): `0x${string}` | null {
  const w = new URLSearchParams(window.location.search).get('wallet')
  return w && isAddress40(w) ? (w as `0x${string}`) : null
}

function writeWalletToUrl(address: string | null) {
  const url = new URL(window.location.href)
  if (address) url.searchParams.set('wallet', address)
  else url.searchParams.delete('wallet')
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}

export function Terminal({ token, onTokenChange, theme, onToggleTheme, view, onViewChange, swapsAvailable }: Props) {
  const watch = useWatchlist()
  const alerts = useAlerts(watch.list, token.symbol)
  const flow = useTokenFlow(token, alerts.onNew)
  const [range, setRange] = useState(0)
  const history = useHistory(token.symbol, range)
  const liveWallets = useMemo(() => aggregateWallets(flow.transfers), [flow.transfers])
  const histWallets = range > 0 && history.data?.rangeSeconds === range ? history.data.wallets : null
  // Followed wallets outside the indexer's top list still fall back to live-window numbers.
  const watchWallets = useMemo(() => {
    if (!histWallets) return liveWallets
    const m = new Map(liveWallets.map((w) => [w.address.toLowerCase(), w]))
    for (const w of histWallets) m.set(w.address.toLowerCase(), w)
    return [...m.values()]
  }, [liveWallets, histWallets])
  const [initialWallet] = useState(walletFromUrl)
  const [selected, setSelected] = useState<`0x${string}` | null>(initialWallet)
  const [lastSelected, setLastSelected] = useState<`0x${string}` | null>(initialWallet)

  const select = useCallback((address: string) => {
    const a = address as `0x${string}`
    setSelected(a)
    setLastSelected(a)
    writeWalletToUrl(a)
  }, [])
  const close = useCallback(() => {
    setSelected(null)
    writeWalletToUrl(null)
  }, [])

  return (
    <TokenContext.Provider value={token}>
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <Header
        onSearch={select}
        token={token}
        onTokenChange={onTokenChange}
        alerts={alerts}
        theme={theme}
        onToggleTheme={onToggleTheme}
        view={view}
        onViewChange={onViewChange}
        swapsAvailable={swapsAvailable}
      />
      <main className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col gap-3 p-3">
        <StatsBar flow={flow} symbol={token.symbol} range={range} onRangeChange={setRange} history={history} />

        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="h-[600px] min-h-0 lg:h-full">
            <FlowFeed flow={flow} symbol={token.symbol} selected={selected} onSelect={select} />
          </div>
          <div className="flex min-h-0 flex-col gap-3">
            <Leaderboard
              className="h-[440px] lg:h-auto lg:flex-[3]"
              wallets={histWallets ?? liveWallets}
              selected={selected}
              onSelect={select}
              isFollowed={watch.has}
              onToggleFollow={watch.toggle}
            />
            <Watchlist
              className="max-h-[320px] lg:max-h-none lg:flex-[2]"
              list={watch.list}
              wallets={watchWallets}
              selected={selected}
              onSelect={select}
              onRemove={watch.toggle}
            />
          </div>
        </div>

        <footer className="shrink-0 text-center text-[11px] text-[var(--subtle)]">
          Live data from Arc mainnet. Sonar only reads the chain and never sends transactions. Not financial advice.
        </footer>
      </main>

      <WalletDrawer open={selected !== null} onClose={close}>
        {lastSelected && (
          <Suspense fallback={<div className="card h-64 animate-pulse" />}>
          <WalletPanel
            key={lastSelected}
            address={lastSelected}
            token={token}
            transfers={flow.transfers}
            followed={watch.has(lastSelected)}
            onToggleFollow={() => watch.toggle(lastSelected)}
            onSelect={select}
            onClose={close}
          />
          </Suspense>
        )}
      </WalletDrawer>
    </div>
    </TokenContext.Provider>
  )
}
