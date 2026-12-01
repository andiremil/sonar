import { formatUsdc } from '@/onchain-money'

export const shortAddr = (addr: string) => `${addr.slice(0, 6)}…${addr.slice(-4)}`

export function timeAgo(tsSeconds: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor(nowMs / 1000 - tsSeconds))
  if (diff < 5) return 'now'
  if (diff < 60) return `${diff}s`
  if (diff < 3600) return `${Math.floor(diff / 60)}m`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`
  return `${Math.floor(diff / 86400)}d`
}

/** Compact USDC amount from a raw 6-decimal ERC-20 value. */
export function compactUsdc(raw: bigint): string {
  const n = Number(formatUsdc(raw))
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })
}

export const isAddress40 = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v.trim())

/** Compact display for a plain number (already in whole token units). */
export function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`
  return n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
}
