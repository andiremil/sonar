interface Props {
  inn: number[]
  out: number[]
  height?: number
  ariaLabel: string
}

/** Mirrored bars: received above the midline, sent below it. */
export function FlowBars({ inn, out, height = 84, ariaLabel }: Props) {
  const n = inn.length
  const W = 400
  const max = Math.max(...inn, ...out, 1)
  const half = height / 2
  const bw = W / n
  return (
    <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-label={ariaLabel}>
      <line x1={0} x2={W} y1={half} y2={half} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {inn.map((v, i) => {
        const h = (v / max) * (half - 2)
        return h > 0 ? <rect key={`i${i}`} x={i * bw + 1} y={half - h} width={Math.max(1, bw - 2)} height={h} rx="1.5" fill="var(--success)" /> : null
      })}
      {out.map((v, i) => {
        const h = (v / max) * (half - 2)
        return h > 0 ? <rect key={`o${i}`} x={i * bw + 1} y={half} width={Math.max(1, bw - 2)} height={h} rx="1.5" fill="var(--danger)" /> : null
      })}
    </svg>
  )
}
