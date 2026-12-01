import { USDC_DECIMALS } from '@/onchain-facts'
import type { FlowTransfer } from '@/lib/stats'

const toNumber = (raw: bigint) => Number(raw) / 10 ** USDC_DECIMALS

export interface Series {
  values: number[]
  start: number
  end: number
}

function range(transfers: FlowTransfer[]): { start: number; end: number } {
  let start = Infinity
  let end = 0
  for (const t of transfers) {
    if (t.ts < start) start = t.ts
    if (t.ts > end) end = t.ts
  }
  if (!Number.isFinite(start)) return { start: 0, end: 0 }
  return { start, end: end === start ? start + 1 : end }
}

function indexFor(ts: number, start: number, end: number, buckets: number) {
  return Math.min(buckets - 1, Math.floor(((ts - start) / (end - start)) * buckets))
}

/** Total transferred amount per time bucket. */
export function volumeSeries(transfers: FlowTransfer[], buckets = 48): Series {
  const { start, end } = range(transfers)
  const values = new Array<number>(buckets).fill(0)
  if (transfers.length === 0) return { values, start, end }
  for (const t of transfers) values[indexFor(t.ts, start, end, buckets)] += toNumber(t.value)
  return { values, start, end }
}

export interface InOutSeries {
  inn: number[]
  out: number[]
  start: number
  end: number
}

/** Received and sent amount for one wallet per time bucket, over the given time range. */
export function inOutSeries(
  transfers: FlowTransfer[],
  address: string,
  bounds: { start: number; end: number },
  buckets = 32,
): InOutSeries {
  const a = address.toLowerCase()
  const { start } = bounds
  const end = bounds.end > start ? bounds.end : start + 1
  const inn = new Array<number>(buckets).fill(0)
  const out = new Array<number>(buckets).fill(0)
  for (const t of transfers) {
    const i = indexFor(t.ts, start, end, buckets)
    if (t.to.toLowerCase() === a) inn[i] += toNumber(t.value)
    if (t.from.toLowerCase() === a) out[i] += toNumber(t.value)
  }
  return { inn, out, start, end }
}

export function timeBounds(transfers: FlowTransfer[]) {
  return range(transfers)
}

export interface Counterparty {
  address: `0x${string}`
  volume: bigint
  count: number
}

export function topCounterparties(transfers: FlowTransfer[], address: string, limit = 5): Counterparty[] {
  const a = address.toLowerCase()
  const map = new Map<string, Counterparty>()
  for (const t of transfers) {
    const incoming = t.to.toLowerCase() === a
    const outgoing = t.from.toLowerCase() === a
    if (!incoming && !outgoing) continue
    const other = incoming ? t.from : t.to
    const key = other.toLowerCase()
    const cur = map.get(key) ?? { address: other, volume: 0n, count: 0 }
    cur.volume += t.value
    cur.count += 1
    map.set(key, cur)
  }
  return [...map.values()].sort((x, y) => (x.volume === y.volume ? 0 : x.volume > y.volume ? -1 : 1)).slice(0, limit)
}

export function formatSpan(seconds: number): string {
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))}s`
  if (seconds < 5400) return `${Math.round(seconds / 60)} min`
  return `${(seconds / 3600).toFixed(1)} h`
}
