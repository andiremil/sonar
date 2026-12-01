import type { Series } from '@/lib/series'

export type Trust = 'official' | 'fake' | 'unknown'

/** ok: a believable price. low-liquidity: no swap big enough to quote. absurd-price: the latest quote is not believable. */
export type Quality = 'ok' | 'low-liquidity' | 'absurd-price'

/** Why a token's volume looks thin: very few wallets, or a few wallets trading it back and forth */
export type ActivityFlag = 'few-wallets' | 'round-trips' | null

export interface SwapMarket {
  token: string
  symbol: string
  volume: number
  swaps: number
  buys: number
  sells: number
  buyVolume: number
  sellVolume: number
  /** null when there is no believable price, see quality */
  price: number | null
  quality: Quality
  changePct: number | null
  lastT: number
  pools: number
  fee: number
  trust: Trust
  /** About when the token's first pool was created, in unix seconds. Null when not known yet. */
  createdT: number | null
  traders: number
  topShare: number
  coverage: number
  flag: ActivityFlag
}

export interface SwapSummary {
  head: number
  rangeSeconds: number
  coveredSeconds: number
  totals: { volume: number; swaps: number; tokens: number; fakeVolume: number; fewWalletsVolume: number }
  series: Series
  markets: SwapMarket[]
}

export interface RecentSwap {
  id: string
  hash: string
  block: number
  t: number
  token: string
  symbol: string
  trust: Trust
  side: 'buy' | 'sell'
  usdc: number
  amount: number
  /** null for swaps too small or too strange to quote */
  price: number | null
}

export interface Candle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  buyV: number
  sellV: number
}

export interface TokenDetail {
  token: string
  symbol: string
  decimals: number | null
  trust: Trust
  rangeSeconds: number
  from: number
  to: number
  price: number | null
  quality: Quality
  changePct: number | null
  high: number
  low: number
  volume: number
  swaps: number
  buys: number
  sells: number
  buyVolume: number
  sellVolume: number
  pools: number
  candles: Candle[]
  wallets: {
    traders: number
    topShare: number
    coverage: number
    flag: ActivityFlag
    roundTripShare: number
    top: { address: string; volume: number; swaps: number; buys: number; sells: number }[]
  }
}

export interface SwapsStatus {
  ready: boolean
  head: number
  swapsBlocksRemaining: number | null
  usdcPools: number
  swaps: number
  /** 'browser' when the page reads the chain itself because no data server is reachable */
  source?: 'browser'
  poolScanBlocksRemaining?: number | null
}

export const SWAP_RANGES = [
  { seconds: 300, label: '5m' },
  { seconds: 900, label: '15m' },
  { seconds: 3600, label: '1h' },
  { seconds: 10800, label: '3h' },
  { seconds: 21600, label: '6h' },
] as const

/** Token symbols come from the token contracts, so strip anything that is not plain text. */
export function safeSymbol(symbol: string): string {
  const clean = symbol.replace(/[^\p{L}\p{N}$._\- ]/gu, '').trim()
  return clean || 'UNKNOWN'
}

const SUBSCRIPT = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉']

/** Prices of fractions of a cent use a short form: 0.0₆7584 means 0.0000007584. */
export function formatPrice(n: number | null | undefined): string {
  // a missing or absurd price is never shown raw
  if (n === null || n === undefined || !Number.isFinite(n) || n <= 0 || n > 1_000_000) return '–'
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (n >= 1) return n.toFixed(4)
  if (n >= 0.0001) return n.toFixed(Math.min(8, Math.max(4, 3 - Math.floor(Math.log10(n)))))
  const zeros = Math.ceil(-Math.log10(n)) - 1
  const digits = Math.round(n * 10 ** (zeros + 4)).toString().slice(0, 4).padStart(4, '0')
  const sub = String(zeros)
    .split('')
    .map((d) => SUBSCRIPT[Number(d)])
    .join('')
  return `0.0${sub}${digits}`
}

/** A price with its dollar sign, or a dash when there is no believable price. */
export function priceLabel(n: number | null | undefined): string {
  const f = formatPrice(n)
  return f === '–' ? f : `$${f}`
}

/** Percent change for display. Moves beyond 1000% come from thin pools, so they are capped. */
export function changeLabel(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '–'
  if (Math.abs(pct) >= 1000) return `${pct > 0 ? '+' : '-'}1000%+`
  return `${pct > 0 ? '+' : ''}${pct.toFixed(Math.abs(pct) >= 100 ? 0 : 1)}%`
}

// ---- Traders ----------------------------------------------------------------

export interface TraderRow {
  address: string
  volume: number
  swaps: number
  buys: number
  sells: number
  buyVolume: number
  sellVolume: number
  tokens: number
  lastT: number
  /** estimated realized result on positions bought and sold inside the window */
  pnl: number
  closed: number
  wins: number
}

export interface TraderBoard {
  head: number
  rangeSeconds: number
  totals: { wallets: number; coverage: number }
  traders: TraderRow[]
}

export interface WalletToken {
  token: string
  symbol: string
  trust: Trust
  volume: number
  buys: number
  sells: number
  buyVolume: number
  sellVolume: number
  pnl: number | null
  price: number
}

export interface WalletDetail {
  address: string
  rangeSeconds: number
  volume: number
  swaps: number
  buys: number
  sells: number
  pnl: number
  lastT: number
  tokens: WalletToken[]
  recent: RecentSwap[]
}
