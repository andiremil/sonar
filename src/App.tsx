import { useState } from 'react'
import { LabelsProvider } from '@/context/LabelsProvider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { MarketsPage } from '@/components/MarketsPage'
import { Terminal } from '@/components/Terminal'
import { usePolling } from '@/hooks/usePolling'
import { useTheme } from '@/hooks/useTheme'
import { DEFAULT_TOKEN, FLOW_TOKENS } from '@/lib/tokens'
import type { SwapsStatus } from '@/lib/swaps'
import type { AppView } from '@/lib/view'

export default function App() {
  const { theme, toggle } = useTheme()
  const [symbol, setSymbol] = useState(DEFAULT_TOKEN.symbol)
  const [view, setView] = useState<AppView>('flow')
  const token = FLOW_TOKENS.find((t) => t.symbol === symbol) ?? DEFAULT_TOKEN

  // The swaps view comes from the optional indexer. Its tab only shows while the indexer answers.
  const swaps = usePolling<SwapsStatus>('/api/swaps/status', 5000)
  const swapsAvailable = swaps.status !== 'unavailable' && swaps.status !== 'loading'
  const activeView: AppView = swapsAvailable ? view : 'flow'

  return (
    <ErrorBoundary>
      <LabelsProvider>
        {activeView === 'swaps' ? (
          <MarketsPage view={activeView} onViewChange={setView} theme={theme} onToggleTheme={toggle} status={swaps.data} />
        ) : (
          /* keyed by token so each token gets its own fresh data feed */
          <Terminal
            key={token.symbol}
            token={token}
            onTokenChange={setSymbol}
            theme={theme}
            onToggleTheme={toggle}
            view={activeView}
            onViewChange={setView}
            swapsAvailable={swapsAvailable}
          />
        )}
      </LabelsProvider>
    </ErrorBoundary>
  )
}
