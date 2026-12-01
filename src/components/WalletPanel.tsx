import { useEffect, useMemo, useState } from 'react'
import { useReadContract } from 'wagmi'
import { erc20Abi } from 'viem'
import { ARC } from '@/lib/chain'
import { ArrowDownLeft, ArrowUpRight, Check, Copy, ExternalLink, Link2, Pencil, Star, X } from 'lucide-react'
import { toast } from 'sonner'
import type { FlowTransfer } from '@/lib/stats'
import { aggregateWallets, walletTransfers } from '@/lib/stats'
import { inOutSeries, timeBounds, topCounterparties } from '@/lib/series'
import { compactNumber, compactUsdc, timeAgo } from '@/lib/format'
import { buildShareLink } from '@/lib/share'
import type { FlowToken } from '@/lib/tokens'
import { USDC_DECIMALS, buildAddressExplorerUrl, buildTxExplorerUrl } from '@/onchain-facts'
import { Amount, usdcDecimalsFor } from '@/onchain-money'
import { useLabels } from '@/context/labels-context'
import { useNow } from '@/hooks/useNow'
import { currencySign } from '@/lib/tokens'
import { AddressButton } from '@/components/AddressButton'
import { FlowBars } from '@/components/FlowBars'

interface Props {
  address: `0x${string}`
  token: FlowToken
  transfers: FlowTransfer[]
  followed: boolean
  onToggleFollow: () => void
  onSelect: (address: string) => void
  onClose: () => void
}

export function WalletPanel({ address, token, transfers, followed, onToggleFollow, onSelect, onClose }: Props) {
  const now = useNow()
  const sign = currencySign(token.symbol)
  const { getLabel, setLabel } = useLabels()
  const label = getLabel(address)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [link, setLink] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void buildShareLink(`/?wallet=${address}`).then((l) => {
      if (active) setLink(l)
    })
    return () => {
      active = false
    }
  }, [address])

  const { data: balance, isLoading } = useReadContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [address],
    chainId: ARC.id,
    query: { refetchInterval: 8000 },
  })

  const { stat, recent, flowSeries, counterparties } = useMemo(() => {
    const mine = walletTransfers(transfers, address)
    return {
      stat: aggregateWallets(mine).find((w) => w.address.toLowerCase() === address.toLowerCase()),
      recent: mine.slice(0, 10),
      flowSeries: inOutSeries(mine, address, timeBounds(transfers)),
      counterparties: topCounterparties(mine, address, 5),
    }
  }, [transfers, address])

  const balanceNumber =
    balance !== undefined ? Number(Amount.fromRaw(balance, usdcDecimalsFor(ARC.id)).toFixed(2).replace(/,/g, '')) : null

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(message)
    } catch {
      toast.error('Could not copy')
    }
  }

  const saveLabel = () => {
    setLabel(address, draft)
    setEditing(false)
  }

  return (
    <section className="card overflow-hidden" aria-label="Wallet details">
      <div className="flex items-start justify-between gap-2 border-b border-[var(--border)] p-4">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">Wallet</p>
          {editing ? (
            <form
              className="mt-1 flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                saveLabel()
              }}
            >
              <input
                autoFocus
                value={draft}
                maxLength={24}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Name this wallet"
                aria-label="Wallet label"
                className="h-10 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm outline-none focus:border-[var(--accent)]"
              />
              <IconBtn label="Save label" onClick={saveLabel}>
                <Check size={16} />
              </IconBtn>
            </form>
          ) : (
            <div className="mt-1 flex items-center gap-1">
              <p className="display truncate text-xl font-semibold">{label ?? 'Unnamed wallet'}</p>
              <IconBtn
                label={label ? 'Edit label' : 'Add label'}
                onClick={() => {
                  setDraft(label ?? '')
                  setEditing(true)
                }}
              >
                <Pencil size={14} />
              </IconBtn>
            </div>
          )}
          <p className="mono mt-1 break-all text-xs text-[var(--subtle)]">{address}</p>
          <div className="mt-2 flex items-center gap-1">
            <IconBtn label="Copy address" onClick={() => void copy(address, 'Address copied')}>
              <Copy size={15} />
            </IconBtn>
            <IconBtn
              label="Copy link to this wallet"
              disabled={!link}
              onClick={() => link && void copy(link, 'Link copied')}
            >
              <Link2 size={15} />
            </IconBtn>
            <a
              href={buildAddressExplorerUrl(ARC.id, address)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View on explorer"
              className="grid h-9 w-9 place-items-center rounded-lg text-[var(--subtle)] hover:text-[var(--accent)]"
            >
              <ExternalLink size={15} />
            </a>
            <IconBtn label={followed ? 'Unfollow wallet' : 'Follow wallet'} onClick={onToggleFollow} pressed={followed}>
              <Star size={15} fill={followed ? 'currentColor' : 'none'} className={followed ? 'text-[var(--accent)]' : ''} />
            </IconBtn>
          </div>
        </div>
        <IconBtn label="Close wallet details" onClick={onClose}>
          <X size={16} />
        </IconBtn>
      </div>

      <div className="space-y-5 p-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">{token.symbol} balance</p>
          <p className="display mt-1 text-4xl font-bold tabular-nums">
            {isLoading ? '…' : balanceNumber !== null ? `${sign}${balanceNumber.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '–'}
          </p>
        </div>

        <dl className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Received" value={stat ? `${sign}${compactUsdc(stat.received)}` : `${sign}0.00`} tone="success" />
          <Stat label="Sent" value={stat ? `${sign}${compactUsdc(stat.sent)}` : `${sign}0.00`} tone="danger" />
          <Stat label="Txs" value={stat ? String(stat.txCount) : '0'} />
        </dl>

        <div>
          <div className="mb-2 flex items-center justify-between text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">
            <span>Flow in window</span>
            <span className="flex items-center gap-3 normal-case tracking-normal">
              <span className="flex items-center gap-1">
                <i className="h-2 w-2 rounded-sm bg-[var(--success)]" /> In
              </span>
              <span className="flex items-center gap-1">
                <i className="h-2 w-2 rounded-sm bg-[var(--danger)]" /> Out
              </span>
            </span>
          </div>
          {stat ? (
            <FlowBars inn={flowSeries.inn} out={flowSeries.out} ariaLabel={`${token.symbol} received and sent over time`} />
          ) : (
            <p className="rounded-xl bg-[var(--surface-muted)] py-6 text-center text-sm text-[var(--subtle)]">
              No transfers in the current window.
            </p>
          )}
        </div>

        {counterparties.length > 0 && (
          <div>
            <p className="mb-1 text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">Top counterparties</p>
            <ul>
              {counterparties.map((c) => (
                <li key={c.address} className="flex items-center gap-2 py-1">
                  <AddressButton address={c.address} onSelect={onSelect} />
                  <span className="text-xs text-[var(--subtle)]">{c.count} {c.count === 1 ? 'tx' : 'txs'}</span>
                  <span className="display ml-auto text-sm font-semibold tabular-nums">
                    {sign}{compactNumber(Number(c.volume) / 10 ** USDC_DECIMALS)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className="mb-1 text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">Recent activity</p>
          {recent.length === 0 && <p className="py-4 text-sm text-[var(--subtle)]">Nothing to show yet.</p>}
          <ul>
            {recent.map((t) => {
              const incoming = t.to.toLowerCase() === address.toLowerCase()
              const other = incoming ? t.from : t.to
              return (
                <li key={t.id} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className={incoming ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>
                    {incoming ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                  </span>
                  <AddressButton address={other} onSelect={onSelect} />
                  <span className="mono text-xs text-[var(--subtle)]">{timeAgo(t.ts, now)}</span>
                  <a
                    href={buildTxExplorerUrl(ARC.id, t.hash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="display ml-auto font-semibold tabular-nums hover:text-[var(--accent)]"
                  >
                    {incoming ? '+' : '-'}{sign}{compactUsdc(t.value)}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </section>
  )
}

function IconBtn({
  children,
  label,
  onClick,
  pressed,
  disabled,
}: {
  children: React.ReactNode
  label: string
  onClick: () => void
  pressed?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--subtle)] hover:text-[var(--accent)] disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'success' | 'danger' }) {
  return (
    <div className="rounded-xl bg-[var(--surface-muted)] p-3">
      <dt className="text-[11px] uppercase tracking-[0.08em] text-[var(--subtle)]">{label}</dt>
      <dd
        className={`display mt-1 text-base font-semibold tabular-nums ${
          tone === 'success' ? 'text-[var(--success)]' : tone === 'danger' ? 'text-[var(--danger)]' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  )
}
