import { Copy, ExternalLink, X } from 'lucide-react'
import { toast } from 'sonner'
import { PriceChart } from '@/components/PriceChart'
import { SwapFeed } from '@/components/SwapFeed'
import { FewWalletsBadge, TrustBadge } from '@/components/TrustBadge'
import { usePolling } from '@/hooks/usePolling'
import { compactNumber } from '@/lib/format'
import { changeLabel, priceLabel, safeSymbol, type RecentSwap, type TokenDetail } from '@/lib/swaps'
import { buildAddressExplorerUrl } from '@/onchain-facts'

const MAINNET = 5042

interface Props {
  token: string
  rangeSeconds: number
  rangeLabel: string
  onClose: () => void
}

export function TokenPanel({ token, rangeSeconds, rangeLabel, onClose }: Props) {
  const detail = usePolling<TokenDetail>(`/api/swaps/token?address=${token}&range=${rangeSeconds}`, 4000)
  const recent = usePolling<{ swaps: RecentSwap[] }>(`/api/swaps/recent?limit=60&token=${token}`, 3000)
  const d = detail.data

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token)
      toast.success('Address copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  const total = d ? d.buyVolume + d.sellVolume : 0
  const buyPct = d && total > 0 ? (d.buyVolume / total) * 100 : 50
  const up = d?.changePct != null && d.changePct > 0
  const down = d?.changePct != null && d.changePct < 0

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <section className="card shrink-0 overflow-hidden" aria-label="Token details">
        <div className="flex items-start gap-2 border-b border-[var(--border)] px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="display truncate text-base font-semibold">{d ? safeSymbol(d.symbol) : '…'}</h2>
              {d && <TrustBadge trust={d.trust} />}
              {d?.wallets.flag && <FewWalletsBadge flag={d.wallets.flag} topShare={d.wallets.topShare} />}
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--subtle)]">
              <span className="num truncate">{token}</span>
              <button onClick={() => void copy()} aria-label="Copy token address" className="grid h-6 w-6 shrink-0 place-items-center rounded hover:text-[var(--accent)]">
                <Copy size={12} />
              </button>
              <a
                href={buildAddressExplorerUrl(MAINNET, token)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="View token on explorer"
                className="grid h-6 w-6 shrink-0 place-items-center rounded hover:text-[var(--accent)]"
              >
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close token details" className="grid h-8 w-8 shrink-0 place-items-center rounded text-[var(--subtle)] hover:text-[var(--ink)]">
            <X size={16} />
          </button>
        </div>

        {d?.trust === 'fake' && (
          <p className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--danger)]">
            This contract uses the name of an official Arc token but is a different contract. Do not treat it as the real one.
          </p>
        )}
        {d?.trust === 'unknown' && (
          <p className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--muted)]">
            Not a listed Arc token. Anyone can create a token with any name, so check the contract before trusting it.
          </p>
        )}

        {d?.wallets.flag && (
          <p className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--danger)]">
            {d.wallets.flag === 'round-trips'
              ? `Only ${d.wallets.traders} wallets traded and ${Math.round(d.wallets.roundTripShare * 100)}% of the volume comes from wallets that both bought and sold this token. `
              : `${Math.round(d.wallets.topShare * 100)}% of the volume comes from one wallet and only ${d.wallets.traders} wallets traded. `}
            Volume like this is often wash trading, so do not read it as real demand.
          </p>
        )}

        {d && d.quality !== 'ok' && (
          <p className="border-b border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--muted)]">
            {d.quality === 'absurd-price'
              ? 'The latest quote for this token is not believable, so no price is shown.'
              : 'Low liquidity: no swap of at least $1 in this window, so no reliable price or chart is shown.'}
          </p>
        )}

        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 px-3 py-3">
          <Item label={`Price (${rangeLabel})`}>
            {d ? (
              <>
                <span className="num text-base font-semibold">{priceLabel(d.price)}</span>
                {d.changePct != null && (
                  <span className={`num ml-1.5 text-xs ${up ? 'text-[var(--success)]' : down ? 'text-[var(--danger)]' : 'text-[var(--subtle)]'}`}>
                    {changeLabel(d.changePct)}
                  </span>
                )}
              </>
            ) : (
              '…'
            )}
          </Item>
          <Item label="Volume">{d ? <span className="num text-base font-semibold">${compactNumber(d.volume)}</span> : '…'}</Item>
          <Item label="Swaps">{d ? <span className="num text-base font-semibold">{d.swaps.toLocaleString()}</span> : '…'}</Item>
          <Item label="High / low">
            {d ? (
              <span className="num text-xs">
                {d.high > 0 ? `${priceLabel(d.high)} / ${priceLabel(d.low)}` : '–'}
              </span>
            ) : (
              '…'
            )}
          </Item>
        </div>

        <div className="px-3 pb-3">
          {d ? (
            <PriceChart
              candles={d.candles}
              from={d.from}
              rangeSeconds={d.rangeSeconds}
              ariaLabel={`${d.symbol} price over the last ${rangeLabel}`}
            />
          ) : (
            <div className="h-[190px] animate-pulse rounded-lg bg-[var(--surface-muted)]" />
          )}
        </div>

        {d && (
          <div className="border-t border-[var(--border)] px-3 py-2">
            <div className="flex items-center justify-between text-xs">
              <span className="num text-[var(--success)]">
                {d.buys} buys · ${compactNumber(d.buyVolume)}
              </span>
              <span className="num text-[var(--danger)]">
                {d.sells} sells · ${compactNumber(d.sellVolume)}
              </span>
            </div>
            <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[var(--danger)]" role="img" aria-label={`${Math.round(buyPct)}% of volume was buys`}>
              <span className="block h-full bg-[var(--success)]" style={{ width: `${buyPct}%` }} />
            </span>
          </div>
        )}

        {d && d.wallets.top.length > 0 && (
          <details className="border-t border-[var(--border)] px-3 py-2">
            <summary className="cursor-pointer select-none text-xs text-[var(--muted)] hover:text-[var(--ink)]">
              {d.wallets.coverage < 0.6 ? 'Looking up wallets…' : `${d.wallets.traders.toLocaleString()} wallets traded · top wallets`}
            </summary>
            <ul className="mt-1.5 space-y-1">
              {d.wallets.top.slice(0, 5).map((w) => (
                <li key={w.address} className="flex items-center gap-2 text-xs">
                  <a
                    href={buildAddressExplorerUrl(MAINNET, w.address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="num text-[var(--ink-2)] hover:text-[var(--accent)]"
                  >
                    {w.address.slice(0, 6)}…{w.address.slice(-4)}
                  </a>
                  <span className="num text-[var(--subtle)]">
                    {w.buys}b/{w.sells}s
                  </span>
                  <span className="num ml-auto">${compactNumber(w.volume)}</span>
                  <span className="num w-9 text-right text-[var(--subtle)]">{d.volume > 0 ? Math.round((w.volume / d.volume) * 100) : 0}%</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <SwapFeed className="min-h-[220px] flex-1" swaps={recent.data?.swaps ?? []} filterSymbol={d?.symbol ?? null} loading={!recent.data} />
    </div>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="th">{label}</p>
      <p className="mt-0.5 truncate">{children}</p>
    </div>
  )
}
