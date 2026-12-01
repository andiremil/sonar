/*
 * Shared swap analytics. It turns a list of decoded Uniswap v4 swaps into the numbers the Swaps tab shows
 * (market table, volume series, token candles, recent swaps). The same code runs in the data server and,
 * when no server is reachable, in the browser.
 */

export interface Pool {
  token: string
  usdcIs0: boolean
  fee: number
  born: number // block where the pool was created, 0 = not looked up yet, -1 = not found
}
export interface Meta {
  symbol: string
  decimals: number
}
export interface SwapRec {
  b: number // block
  i: number // log index
  t: number // timestamp (s)
  h: string // tx hash
  p: string // pool id
  u: number // USDC amount from the swapper's side (negative = swapper paid USDC, i.e. a buy)
  x: number // token amount from the swapper's side
  px: number // execution price, USDC per token
  w: number // trader (the wallet that sent the transaction): index into walletList, -1 not looked up yet, -2 not found
}
export interface Ctx {
  swaps: SwapRec[]
  pools: Map<string, Pool>
  metas: Map<string, Meta>
  walletList: string[]
  head: number
  headTs: number
}
export type Trust = 'official' | 'fake' | 'unknown'

// Official Arc mainnet token contracts from the Arc contract-addresses reference. They are only used to
// recognise the real tokens and to flag other contracts that borrow their names.
export const OFFICIAL_TOKENS = new Map<string, string>([
  ['0xbef5f6d51cb62b58e6a8f77868681825c6fe21c1', 'EURC'], // arc-studio-allow-onchain-literal
  ['0x8a5d989bbb96929f689b0200f435f53da42bf490', 'USYC'], // arc-studio-allow-onchain-literal
  ['0x171a4217b86a807a64eb94757db6849fb4bdbaa0', 'cirBTC'], // arc-studio-allow-onchain-literal
  ['0x128cc466b61f542da60c70e3aa11c10e19b84edb', 'WETH'], // arc-studio-allow-onchain-literal
])
const normSymbol = (sym: string) => sym.toUpperCase().replace(/[^A-Z0-9]/g, '')
const PROTECTED_SYMBOLS = new Set([...OFFICIAL_TOKENS.values(), 'USDC'].map(normSymbol))

const SERIES_BUCKETS = 48
const CANDLES = 40
const BLOCK_SECONDS = 0.5 // observed average, used only to estimate when a pool was created

/** A price only counts when it comes from a swap of at least this many USDC. Smaller swaps give meaningless prices. */
export const PRICE_MIN_USD = 1
/** Unit prices outside this range come from broken or nearly empty pools, so they are never shown. */
const PRICE_MAX = 1_000_000
const PRICE_MIN = 1e-12
const saneUnitPrice = (px: number) => Number.isFinite(px) && px >= PRICE_MIN && px <= PRICE_MAX
/** The price a swap can be quoted at, or null when it was too small or too strange to trust. */
const quotedPrice = (s: SwapRec) => (Math.abs(s.u) >= PRICE_MIN_USD && saneUnitPrice(s.px) ? s.px : null)

/** ok: a believable price from real size. low-liquidity: no swap big enough to quote. absurd-price: the latest quote is not believable. */
export type Quality = 'ok' | 'low-liquidity' | 'absurd-price'

export const symbolOf = (c: Ctx, token: string) => c.metas.get(token)?.symbol ?? token.slice(0, 8)

// characters that are easy to swap for a letter in a copied name (U5DC, EUR0 ...)
const CONFUSABLE: Record<string, string> = { '0': 'O', '1': 'I', '3': 'E', '4': 'A', '5': 'S', '7': 'T', '8': 'B', $: 'S' }
const canonical = (sym: string) =>
  sym
    .toUpperCase()
    .replace(/[0134578$]/g, (ch) => CONFUSABLE[ch] ?? ch)
    .replace(/[^A-Z]/g, '')
const PROTECTED_CANONICAL = new Set([...PROTECTED_SYMBOLS].map(canonical))

/** True when a name is, or is dressed up to look like, one of the names we protect. */
function copiesProtectedName(sym: string): boolean {
  const n = normSymbol(sym)
  if (n === '') return false
  if (PROTECTED_SYMBOLS.has(n) || PROTECTED_CANONICAL.has(canonical(sym))) return true
  // the real name with one or two characters added, such as USDC.e or EURC2
  for (const p of PROTECTED_SYMBOLS) if (p.length >= 4 && n.length <= p.length + 2 && n.includes(p)) return true
  return false
}

export function trustOf(c: Ctx, token: string): Trust {
  if (OFFICIAL_TOKENS.has(token)) return 'official'
  return copiesProtectedName(symbolOf(c, token)) ? 'fake' : 'unknown'
}

interface TraderStat {
  vol: number
  swaps: number
  buys: number
  sells: number
}

interface Market {
  token: string
  volume: number
  swaps: number
  buys: number
  sells: number
  buyVolume: number
  sellVolume: number
  firstT: number
  firstPx: number
  lastT: number
  lastPx: number
  lastRawT: number
  lastRawPx: number // latest quote from a swap of real size, even when it is not believable
  fee: number
  pools: Set<string>
  resolved: number // swaps whose trader is known
  born: number // earliest pool creation block, 0 = unknown
  traders: Map<number, TraderStat>
}

/**
 * How spread out the trading is. A token whose volume comes from one or two wallets, or mostly from a few
 * wallets that both buy and sell it, is flagged.
 */
function diversity(m: { volume: number; swaps: number; resolved: number; traders: Map<number, TraderStat> }) {
  let resolvedVolume = 0
  let top = 0
  let roundTrip = 0
  for (const t of m.traders.values()) {
    resolvedVolume += t.vol
    if (t.vol > top) top = t.vol
    if (t.buys > 0 && t.sells > 0) roundTrip += t.vol
  }
  const coverage = m.swaps === 0 ? 0 : m.resolved / m.swaps
  const topShare = resolvedVolume > 0 ? top / resolvedVolume : 0
  const roundTripShare = resolvedVolume > 0 ? roundTrip / resolvedVolume : 0
  const few = m.volume >= 50 && m.resolved >= 8 && coverage >= 0.6 && (m.traders.size <= 2 || topShare >= 0.7)
  const trips = !few && m.volume >= 100 && m.resolved >= 10 && coverage >= 0.6 && m.traders.size <= 6 && roundTripShare >= 0.7
  const flag: 'few-wallets' | 'round-trips' | null = few ? 'few-wallets' : trips ? 'round-trips' : null
  return { traders: m.traders.size, topShare, coverage, flag, roundTripShare }
}

/** Official tokens are never flagged: one large trade can skew a thin window without meaning anything is wrong. */
function diversityFor(c: Ctx, token: string, m: Parameters<typeof diversity>[0]) {
  const d = diversity(m)
  return trustOf(c, token) === 'official' ? { ...d, flag: null } : d
}

function addTrader(m: { resolved: number; traders: Map<number, TraderStat> }, s: SwapRec) {
  if (s.w < 0) return
  m.resolved += 1
  let tr = m.traders.get(s.w)
  if (!tr) {
    tr = { vol: 0, swaps: 0, buys: 0, sells: 0 }
    m.traders.set(s.w, tr)
  }
  tr.vol += Math.abs(s.u)
  tr.swaps += 1
  if (s.u < 0) tr.buys += 1
  else tr.sells += 1
}

export function summarize(c: Ctx, rangeSeconds: number) {
  const to = Math.floor(Date.now() / 1000)
  const from = to - rangeSeconds
  const values = new Array<number>(SERIES_BUCKETS).fill(0)
  const markets = new Map<string, Market>()
  let volume = 0
  let count = 0
  let fakeVolume = 0
  let minT = Infinity
  for (const s of c.swaps) {
    if (s.t < minT) minT = s.t
    if (s.t < from) continue
    const pool = c.pools.get(s.p)
    if (!pool) continue
    const v = Math.abs(s.u)
    // totals and the chart leave out contracts that copy the name of an official token
    if (trustOf(c, pool.token) === 'fake') {
      fakeVolume += v
    } else {
      volume += v
      count += 1
      values[Math.min(SERIES_BUCKETS - 1, Math.floor(((s.t - from) / rangeSeconds) * SERIES_BUCKETS))] += v
    }
    let m = markets.get(pool.token)
    if (!m) {
      m = {
        token: pool.token,
        volume: 0,
        swaps: 0,
        buys: 0,
        sells: 0,
        buyVolume: 0,
        sellVolume: 0,
        firstT: Infinity,
        firstPx: 0,
        lastT: 0,
        lastPx: 0,
        lastRawT: 0,
        lastRawPx: 0,
        fee: pool.fee,
        pools: new Set(),
        resolved: 0,
        born: 0,
        traders: new Map(),
      }
      markets.set(pool.token, m)
    }
    m.volume += v
    m.swaps += 1
    m.pools.add(s.p)
    if (pool.born > 0 && (m.born === 0 || pool.born < m.born)) m.born = pool.born
    addTrader(m, s)
    // the swapper paid USDC, so this swap bought the token
    if (s.u < 0) {
      m.buys += 1
      m.buyVolume += v
    } else {
      m.sells += 1
      m.sellVolume += v
    }
    if (v >= PRICE_MIN_USD) {
      if (s.t >= m.lastRawT) {
        m.lastRawT = s.t
        m.lastRawPx = s.px
      }
      if (saneUnitPrice(s.px)) {
        if (s.t < m.firstT) {
          m.firstT = s.t
          m.firstPx = s.px
        }
        if (s.t >= m.lastT) {
          m.lastT = s.t
          m.lastPx = s.px
        }
      }
    }
  }
  const rows = [...markets.values()]
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 100)
    .map((m) => {
      const absurd = m.lastRawPx > 0 && !saneUnitPrice(m.lastRawPx)
      const quality: Quality = absurd ? 'absurd-price' : m.lastPx > 0 ? 'ok' : 'low-liquidity'
      return {
      token: m.token,
      symbol: symbolOf(c, m.token),
      volume: m.volume,
      swaps: m.swaps,
      buys: m.buys,
      sells: m.sells,
      buyVolume: m.buyVolume,
      sellVolume: m.sellVolume,
      quality,
      price: quality === 'ok' ? m.lastPx : null,
      changePct: quality === 'ok' && m.firstPx > 0 && m.lastT > m.firstT ? ((m.lastPx - m.firstPx) / m.firstPx) * 100 : null,
      lastT: m.lastT,
      pools: m.pools.size,
      fee: m.fee,
      trust: trustOf(c, m.token),
      createdT: m.born > 0 ? Math.round(c.headTs - (c.head - m.born) * BLOCK_SECONDS) : null,
      ...diversityFor(c, m.token, m),
      }
    })
  const fewWalletsVolume = rows.reduce((sum, r) => sum + (r.flag && r.trust !== 'fake' ? r.volume : 0), 0)
  return {
    head: c.head,
    rangeSeconds,
    from,
    to,
    coveredSeconds: Number.isFinite(minT) ? Math.max(0, to - Math.max(from, minT)) : 0,
    totals: {
      volume,
      swaps: count,
      tokens: [...markets.keys()].filter((t) => trustOf(c, t) !== 'fake').length,
      fakeVolume,
      fewWalletsVolume,
    },
    series: { values, start: from, end: to },
    markets: rows,
  }
}

export function recentSwaps(c: Ctx, o: { limit: number; token?: string; fakes: boolean }) {
  const recent = c.swaps
    .filter((s) => {
      // recent activity only, and skip dust swaps below one cent that would clutter the feed
        if (s.b < c.head - 3000 || Math.abs(s.u) < 0.01) return false
      const t = c.pools.get(s.p)?.token
      if (o.token) return t === o.token
      return o.fakes || (t !== undefined && trustOf(c, t) !== 'fake')
    })
    .sort((a, b) => (a.b === b.b ? b.i - a.i : b.b - a.b))
    .slice(0, o.limit)
    .map((s) => {
      const token = c.pools.get(s.p)?.token ?? ''
      return {
        id: `${s.h}-${s.i}`,
        hash: s.h,
        block: s.b,
        t: s.t,
        token,
        symbol: symbolOf(c, token),
        trust: trustOf(c, token),
        side: s.u < 0 ? ('buy' as const) : ('sell' as const),
        usdc: Math.abs(s.u),
        amount: Math.abs(s.x),
        price: quotedPrice(s),
      }
    })
  return { head: c.head, swaps: recent }
}

interface Candle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  buyV: number
  sellV: number
}

export function tokenDetail(c: Ctx, token: string, rangeSeconds: number) {
  const to = Math.floor(Date.now() / 1000)
  const from = to - rangeSeconds
  const mine = c.swaps
    .filter((s) => s.t >= from && c.pools.get(s.p)?.token === token)
    .sort((a, b) => (a.b === b.b ? a.i - b.i : a.b - b.b))
  const slots = new Map<number, Candle>()
  let volume = 0
  let buys = 0
  let sells = 0
  let buyVolume = 0
  let sellVolume = 0
  let high = 0
  let low = Infinity
  let sawAbsurd = false
  const poolIds = new Set<string>()
  const tm = { volume: 0, swaps: mine.length, resolved: 0, traders: new Map<number, TraderStat>() }
  for (const s of mine) {
    const v = Math.abs(s.u)
    poolIds.add(s.p)
    tm.volume += v
    addTrader(tm, s)
    volume += v
    if (s.u < 0) {
      buys += 1
      buyVolume += v
    } else {
      sells += 1
      sellVolume += v
    }
    const idx = Math.min(CANDLES - 1, Math.floor(((s.t - from) / rangeSeconds) * CANDLES))
    let cd = slots.get(idx)
    const priced = v >= PRICE_MIN_USD && saneUnitPrice(s.px)
    if (v >= PRICE_MIN_USD && !saneUnitPrice(s.px)) sawAbsurd = true
    if (!cd) {
      cd = { t: from + Math.round((idx / CANDLES) * rangeSeconds), o: priced ? s.px : 0, h: 0, l: Infinity, c: 0, v: 0, buyV: 0, sellV: 0 }
      slots.set(idx, cd)
    }
    cd.v += v
    if (s.u < 0) cd.buyV += v
    else cd.sellV += v
    if (priced) {
      if (cd.o === 0) cd.o = s.px
      cd.c = s.px
      cd.h = Math.max(cd.h, s.px)
      cd.l = Math.min(cd.l, s.px)
      high = Math.max(high, s.px)
      low = Math.min(low, s.px)
    }
  }
  const candles = [...slots.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, cd]) => cd)
    .filter((cd) => cd.o > 0)
    .map((cd) => ({ ...cd, l: Number.isFinite(cd.l) ? cd.l : cd.o }))
  const first = candles[0]?.o ?? 0
  const last = candles[candles.length - 1]?.c ?? 0
  return {
    token,
    symbol: symbolOf(c, token),
    decimals: c.metas.get(token)?.decimals ?? null,
    trust: trustOf(c, token),
    rangeSeconds,
    from,
    to,
    quality: (last > 0 ? 'ok' : sawAbsurd ? 'absurd-price' : 'low-liquidity'),
    price: last > 0 ? last : null,
    changePct: first > 0 && candles.length > 1 ? ((last - first) / first) * 100 : null,
    high,
    low: Number.isFinite(low) ? low : 0,
    volume,
    swaps: mine.length,
    buys,
    sells,
    buyVolume,
    sellVolume,
    pools: poolIds.size,
    candles,
    wallets: {
      ...diversityFor(c, token, tm),
      top: [...tm.traders.entries()]
        .sort((a, b) => b[1].vol - a[1].vol)
        .slice(0, 8)
        .map(([w, t]) => ({
          address: c.walletList[w],
          volume: t.vol,
          swaps: t.swaps,
          buys: t.buys,
          sells: t.sells,
        })),
    },
  }
}

// ---- Traders ----------------------------------------------------------------

interface TokenFlow {
  buyUsd: number
  buyTok: number
  sellUsd: number
  sellTok: number
  vol: number
  buys: number
  sells: number
  lastPx: number
  lastT: number
}

const emptyFlow = (): TokenFlow => ({ buyUsd: 0, buyTok: 0, sellUsd: 0, sellTok: 0, vol: 0, buys: 0, sells: 0, lastPx: 0, lastT: 0 })

/**
 * Realized result on the part of a position that was both bought and sold inside the window, at the average
 * buy price. Anything bought earlier or not yet sold is left out, so this is an estimate, not a full PnL.
 */
function realized(f: TokenFlow) {
  const matched = Math.min(f.buyTok, f.sellTok)
  if (matched <= 0) return { pnl: 0, closed: false }
  return { pnl: f.sellUsd * (matched / f.sellTok) - f.buyUsd * (matched / f.buyTok), closed: true }
}

function addFlow(f: TokenFlow, s: SwapRec) {
  const v = Math.abs(s.u)
  f.vol += v
  if (s.u < 0) {
    f.buys += 1
    f.buyUsd += v
    f.buyTok += Math.abs(s.x)
  } else {
    f.sells += 1
    f.sellUsd += v
    f.sellTok += Math.abs(s.x)
  }
  if (v >= PRICE_MIN_USD && saneUnitPrice(s.px) && s.t >= f.lastT) {
    f.lastT = s.t
    f.lastPx = s.px
  }
}

export function traderBoard(c: Ctx, rangeSeconds: number) {
  const to = Math.floor(Date.now() / 1000)
  const from = to - rangeSeconds
  const wallets = new Map<number, { swaps: number; lastT: number; tokens: Map<string, TokenFlow> }>()
  let inRange = 0
  let known = 0
  for (const s of c.swaps) {
    if (s.t < from) continue
    inRange += 1
    if (s.w < 0) continue
    const pool = c.pools.get(s.p)
    if (!pool || trustOf(c, pool.token) === 'fake') continue
    known += 1
    let w = wallets.get(s.w)
    if (!w) {
      w = { swaps: 0, lastT: 0, tokens: new Map() }
      wallets.set(s.w, w)
    }
    w.swaps += 1
    if (s.t > w.lastT) w.lastT = s.t
    let f = w.tokens.get(pool.token)
    if (!f) {
      f = emptyFlow()
      w.tokens.set(pool.token, f)
    }
    addFlow(f, s)
  }
  const rows = [...wallets.entries()].map(([id, w]) => {
    let volume = 0
    let buys = 0
    let sells = 0
    let buyVolume = 0
    let sellVolume = 0
    let pnl = 0
    let closed = 0
    let wins = 0
    for (const f of w.tokens.values()) {
      volume += f.vol
      buys += f.buys
      sells += f.sells
      buyVolume += f.buyUsd
      sellVolume += f.sellUsd
      const r = realized(f)
      if (r.closed) {
        closed += 1
        pnl += r.pnl
        if (r.pnl > 0) wins += 1
      }
    }
    return { address: c.walletList[id], volume, swaps: w.swaps, buys, sells, buyVolume, sellVolume, tokens: w.tokens.size, lastT: w.lastT, pnl, closed, wins }
  })
  // the client re-sorts, so send the leaders of each ranking it offers
  const keep = new Map<string, (typeof rows)[number]>()
  for (const r of [...rows].sort((a, b) => b.volume - a.volume).slice(0, 100)) keep.set(r.address, r)
  for (const r of [...rows].filter((x) => x.closed > 0).sort((a, b) => b.pnl - a.pnl).slice(0, 50)) keep.set(r.address, r)
  for (const r of [...rows].sort((a, b) => b.swaps - a.swaps).slice(0, 50)) keep.set(r.address, r)
  return {
    head: c.head,
    rangeSeconds,
    from,
    to,
    totals: { wallets: wallets.size, coverage: inRange === 0 ? 0 : known / inRange },
    traders: [...keep.values()],
  }
}

export function walletDetail(c: Ctx, address: string, rangeSeconds: number) {
  const to = Math.floor(Date.now() / 1000)
  const from = to - rangeSeconds
  const id = c.walletList.findIndex((a) => a.toLowerCase() === address)
  const mine = id < 0 ? [] : c.swaps.filter((s) => s.w === id && s.t >= from)
  const tokens = new Map<string, TokenFlow>()
  for (const s of mine) {
    const token = c.pools.get(s.p)?.token
    if (!token) continue
    let f = tokens.get(token)
    if (!f) {
      f = emptyFlow()
      tokens.set(token, f)
    }
    addFlow(f, s)
  }
  let volume = 0
  let pnl = 0
  let buys = 0
  let sells = 0
  let lastT = 0
  const rows = [...tokens.entries()]
    .map(([token, f]) => {
      const r = realized(f)
      volume += f.vol
      buys += f.buys
      sells += f.sells
      if (f.lastT > lastT) lastT = f.lastT
      if (trustOf(c, token) !== 'fake') pnl += r.pnl
      return {
        token,
        symbol: symbolOf(c, token),
        trust: trustOf(c, token),
        volume: f.vol,
        buys: f.buys,
        sells: f.sells,
        buyVolume: f.buyUsd,
        sellVolume: f.sellUsd,
        pnl: r.closed ? r.pnl : null,
        price: f.lastPx,
      }
    })
    .sort((a, b) => b.volume - a.volume)
  const recent = [...mine]
    .sort((a, b) => (a.b === b.b ? b.i - a.i : b.b - a.b))
    .slice(0, 40)
    .map((s) => {
      const token = c.pools.get(s.p)?.token ?? ''
      return {
        id: `${s.h}-${s.i}`,
        hash: s.h,
        block: s.b,
        t: s.t,
        token,
        symbol: symbolOf(c, token),
        trust: trustOf(c, token),
        side: s.u < 0 ? ('buy' as const) : ('sell' as const),
        usdc: Math.abs(s.u),
        amount: Math.abs(s.x),
        price: quotedPrice(s),
      }
    })
  return { address, rangeSeconds, from, to, volume, swaps: mine.length, buys, sells, pnl, lastT, tokens: rows, recent }
}
