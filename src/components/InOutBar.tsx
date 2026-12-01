/** Thin bar showing the share of received (green) versus sent (red) value. */
export function InOutBar({ received, sent }: { received: bigint; sent: bigint }) {
  const total = received + sent
  const pct = total === 0n ? 50 : Number((received * 1000n) / total) / 10
  return (
    <span
      className="block h-1 w-14 overflow-hidden rounded-full bg-[var(--danger)]"
      role="img"
      aria-label={`${Math.round(pct)}% received, ${Math.round(100 - pct)}% sent`}
    >
      <span className="block h-full bg-[var(--success)]" style={{ width: `${pct}%` }} />
    </span>
  )
}
