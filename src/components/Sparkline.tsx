import { useId, useState } from 'react'
import { compactNumber } from '@/lib/format'

interface Props {
  values: number[]
  height?: number
  /** Formats the hovered bucket value. */
  format?: (v: number) => string
  ariaLabel: string
}

export function Sparkline({ values, height = 72, format = compactNumber, ariaLabel }: Props) {
  const gid = useId()
  const [hover, setHover] = useState<number | null>(null)
  const W = 400
  const max = Math.max(...values, 1)
  const n = values.length
  const step = n > 1 ? W / (n - 1) : W
  const pts = values.map((v, i) => [i * step, height - 4 - (v / max) * (height - 12)] as const)
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `${line} L${W},${height} L0,${height} Z`
  const hv = hover !== null ? pts[hover] : null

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
          setHover(Math.max(0, Math.min(n - 1, Math.round(x / step))))
        }}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
        {hv && <line x1={hv[0]} x2={hv[0]} y1={0} y2={height} stroke="var(--border-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      {hv && hover !== null && (
        <span
          className="mono pointer-events-none absolute top-0 -translate-x-1/2 rounded-md bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] tabular-nums"
          style={{ left: `${Math.min(92, Math.max(8, (hv[0] / W) * 100))}%` }}
        >
          {format(values[hover])}
        </span>
      )}
    </div>
  )
}
