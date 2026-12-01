import { Copy, ExternalLink, X } from 'lucide-react'
import { toast } from 'sonner'
import { TrustBadge } from '@/components/TrustBadge'
import { useNow } from '@/hooks/useNow'
import { usePolling } from '@/hooks/usePolling'
import { compactNumber, shortAddr, timeAgo } from '@/lib/format'
import { formatPrice, safeSymbol, type WalletDetail } from '@/lib/swaps'
import { buildAddressExplorerUrl, buildTxExplorerUrl } from '@/onchain-facts'

const MAINNET = 5042

interface Props {
  address: string
  rangeSeconds: number
  rangeLabel: string
  onClose: () => void
  onOpenToken: (token: string) => void
}

function Money({ value, signed = false }: { value: number; signed?: boolean }) {
  const up = value > 0
  const down = value < 0
  return (
    <span className={signed ? (up ? 'text-[var(--success)]' : down ? 'text-[var(--danger)]' : '') : ''}>
      {signed ? (up ? '+' : down ? '-' : '') : ''}${compactNumber(Math.abs(value))}
    </span>
  )
}

/** One wallet's swaps on mainnet: what it traded, the estimated result, and its latest swaps. */
export function WalletSwapsPanel({ address, rangeSeconds, rangeLabel, onClose, onOpenToken }: Props) {
  const detail = usePolling<WalletDetail>(`/api/swaps/wallet?address=${address}&range=${rangeSeconds}`, 5000)
  const now = useNow()
  const d = detail.data

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address)
      toast.success('Address copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <section className="card flex h-full min-h-0 flex-col overflow-hidden" aria-label="Wallet details">
      <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="display truncate text-sm font-semibold">Wallet {shortAddr(address)}</p>
          <p className="num truncate text-[11px] text-[var(--subtle)]">{address}</p>
        </div>
        <button onClick={() => void copy()} aria-label="Copy address" className="grid h-8 w-8 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-muted)]">
          <Copy size={14} />
        </button>
        <a
          href={buildAddressExplorerUrl(MAINNET, address)}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in explorer"
          className="grid h-8 w-8 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-muted)]"
        >
          <ExternalLink size={14} />
        </a>
        <button onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-muted)]">
          <X size={15} />
        </button>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-x-4 gap-y-2.5 border-b border-[var(--border)] px-3 py-3">
        <div>
          <p className="th">Volume ({rangeLabel})</p>
          <p className="num text-base font-semibold">{d ? <Money value={d.volume} /> : '…'}</p>
        </div>
        <div>
          <p className="th">Est. PnL</p>
          <p className="num text-base font-semibold">{d ? <Money value={d.pnl} signed /> : '…'}</p>
        </div>
        <div>
          <p className="th">Swaps</p>
          <p className="num text-sm">{d ? d.swaps.toLocaleString() : '…'}</p>
        </div>
        <div>
          <p className="th">Buys / sells</p>
          <p className="num text-sm">
            {d ? (
              <>
                <span className="text-[var(--success)]">{d.buys}</span> / <span className="text-[var(--danger)]">{d.sells}</span>
              </>
            ) : (
              '…'
            )}
          </p>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {d && d.swaps === 0 && (
          <p className="p-6 text-center text-sm text-[var(--subtle)]">No swaps from this wallet in the last {rangeLabel}.</p>
        )}

        {d && d.tokens.length > 0 && (
          <>
            <p className="th border-b border-[var(--border)] px-3 py-1.5">Tokens traded</p>
            {d.tokens.map((t) => (
              <button
                key={t.token}
                onClick={() => onOpenToken(t.token)}
                className="grid w-full grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-x-2 border-b border-[var(--border)] px-3 py-1.5 text-left text-[13px] hover:bg-[var(--surface-muted)]"
              >
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate font-semibold">{safeSymbol(t.symbol)}</span>
                  <TrustBadge trust={t.trust} />
                </span>
                <span className="num text-right">${compactNumber(t.volume)}</span>
                <span className="num text-right">
                  {t.pnl === null ? <span className="text-[var(--subtle)]">–</span> : <Money value={t.pnl} signed />}
                </span>
              </button>
            ))}
          </>
        )}

        {d && d.recent.length > 0 && (
          <>
            <p className="th border-b border-[var(--border)] px-3 py-1.5">Latest swaps</p>
            {d.recent.map((s) => (
              <a
                key={s.id}
                href={buildTxExplorerUrl(MAINNET, s.hash)}
                target="_blank"
                rel="noreferrer"
                className="grid grid-cols-[34px_38px_minmax(0,1fr)_64px] items-center gap-x-2 border-b border-[var(--border)] px-3 py-1.5 text-xs hover:bg-[var(--surface-muted)]"
              >
                <span className="num text-[var(--subtle)]">{timeAgo(s.t, now)}</span>
                <span className={`font-semibold uppercase ${s.side === 'buy' ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{s.side}</span>
                <span className="truncate">
                  {safeSymbol(s.symbol)} <span className="num text-[var(--subtle)]">${formatPrice(s.price)}</span>
                </span>
                <span className="num text-right">${compactNumber(s.usdc)}</span>
              </a>
            ))}
          </>
        )}
      </div>

      <p className="shrink-0 border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--subtle)]">
        The result is an estimate: it counts only what this wallet both bought and sold in the window. The sender may be a bot or relayer.
      </p>
    </section>
  )
}
