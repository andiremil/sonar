import { BadgeCheck, Repeat2, TriangleAlert, Users } from 'lucide-react'
import type { Trust } from '@/lib/swaps'

/** Warns when a token's volume looks thin: very few wallets, or a few wallets trading it back and forth. */
export function FewWalletsBadge({ flag, topShare }: { flag: 'few-wallets' | 'round-trips'; topShare: number }) {
  const trips = flag === 'round-trips'
  return (
    <span
      title={
        trips
          ? 'A handful of wallets account for most of the volume and both buy and sell the token. It may be wash trading.'
          : `Most volume comes from very few wallets (the top wallet makes ${Math.round(topShare * 100)}%). It may be wash trading.`
      }
      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--danger)]"
    >
      {trips ? <Repeat2 size={10} aria-hidden /> : <Users size={10} aria-hidden />}{' '}
      <span className="hidden sm:inline">{trips ? 'Round trips' : 'Few wallets'}</span>
    </span>
  )
}

/** Says why a token has no price: too little liquidity, or a quote that is not believable. */
export function LowLiquidityBadge({ quality }: { quality: 'low-liquidity' | 'absurd-price' }) {
  return (
    <span
      title={
        quality === 'absurd-price'
          ? 'The latest quote for this token is not believable, so no price is shown.'
          : 'No swap of at least $1 in this window, so no reliable price is shown.'
      }
      className="inline-flex shrink-0 items-center rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--subtle)]"
    >
      Low liquidity
    </span>
  )
}

/** Marks official Arc tokens, and contracts that copy an official token's name. */
export function TrustBadge({ trust }: { trust: Trust }) {
  if (trust === 'official') {
    return (
      <span
        title="Listed in the Arc contract addresses"
        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--success)]"
      >
        <BadgeCheck size={10} aria-hidden /> <span className="hidden sm:inline">Official</span>
      </span>
    )
  }
  if (trust === 'fake') {
    return (
      <span
        title="A different contract using the name of an official Arc token"
        className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--surface-strong)] px-1 py-px text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--danger)]"
      >
        <TriangleAlert size={10} aria-hidden /> <span className="hidden sm:inline">Likely fake</span>
      </span>
    )
  }
  return null
}
