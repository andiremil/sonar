import { useState } from 'react'
import { formatPrice, type Candle } from '@/lib/swaps'
import { compactNumber } from '@/lib/format'

const W = 600
const SLOTS = 40
const VOL_SHARE = 0.22

interface Props {
  candles: Candle[]
  from: number
  rangeSeconds: number
  height?: number
  ariaLabel: string
}

/** Candles from real swap prices, with traded volume underneath. Empty time slots stay empty. */
export function PriceChart({ candles, from, rangeSeconds, height = 190, ariaLabel }: Props) {
  const [hover, setHover] = useState<number | null>(null)
  if (candles.length === 0) {
    return (
      <div className="grid place-items-center rounded-lg bg-[var(--surface-muted)] text-sm text-[var(--subtle)]" style={{ height }}>
        No priced swaps in this window.
      </div>
    )
  }

  const priceH = height * (1 - VOL_SHARE) - 8
  const lo = Math.min(...candles.map((c) => c.l))
  const hi = Math.max(...candles.map((c) => c.h))
  const span = hi - lo || hi * 0.02 || 1
  const y = (p: number) => 4 + (1 - (p - lo) / span) * (priceH - 8)
  const maxV = Math.max(...candles.map((c) => c.v), 1)
  const slotW = W / SLOTS
  const cw = Math.max(2, slotW * 0.62)
  const xOf = (c: Candle) => (((c.t - from) / rangeSeconds) * SLOTS + 0.5) * slotW
  const hc = hover !== null ? candles[hover] : null

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${height}`}
        preserveAspectRatio="none"
        className="block w-full"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          const x = ((e.clientX - r.left) / r.width) * W
          let best = 0
          let bestD = Infinity
          candles.forEach((c, i) => {
            const d = Math.abs(xOf(c) - x)
            if (d < bestD) {
              bestD = d
              best = i
            }
          })
          setHover(best)
        }}
      >
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={0} x2={W} y1={4 + f * (priceH - 8)} y2={4 + f * (priceH - 8)} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {candles.map((c, i) => {
          const x = xOf(c)
          const up = c.c >= c.o
          const color = up ? 'var(--success)' : 'var(--danger)'
          const top = y(Math.max(c.o, c.c))
          const bodyH = Math.max(1.5, Math.abs(y(c.o) - y(c.c)))
          const vh = (c.v / maxV) * (height * VOL_SHARE - 4)
          return (
            <g key={`${c.t}-${i}`} opacity={hover === null || hover === i ? 1 : 0.55}>
              <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="1" vectorEffect="non-scaling-stroke" />
              <rect x={x - cw / 2} y={top} width={cw} height={bodyH} fill={color} rx="0.5" />
              <rect x={x - cw / 2} y={height - vh} width={cw} height={vh} fill={color} opacity="0.35" />
            </g>
          )
        })}
      </svg>
      <span className="num pointer-events-none absolute left-1 top-0 text-[10px] text-[var(--subtle)]">${formatPrice(hi)}</span>
      <span className="num pointer-events-none absolute left-1 text-[10px] text-[var(--subtle)]" style={{ top: priceH - 14 }}>
        ${formatPrice(lo)}
      </span>
      {hc && (
        <div className="num pointer-events-none absolute right-1 top-0 rounded-md bg-[var(--surface-strong)] px-2 py-1 text-[10px] leading-4 text-[var(--ink-2)]">
          O {formatPrice(hc.o)} H {formatPrice(hc.h)} L {formatPrice(hc.l)} C {formatPrice(hc.c)}
          <br />
          Vol ${compactNumber(hc.v)} (buy ${compactNumber(hc.buyV)} / sell ${compactNumber(hc.sellV)})
        </div>
      )}
    </div>
  )
}
