/**
 * Sonar indexer: keeps a rolling window of ERC-20 Transfer events for Arc mainnet (read only)
 * and serves aggregated summaries to the app. Run with `bun run server`.
 *
 * Cold start: reads the chain head first, scans the newest blocks first so the app has
 * live data immediately, then backfills backwards to the target depth.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { getChain, getUsdc } from '../src/onchain-facts'
import { OFFICIAL_TOKENS } from '../src/lib/swapsCore'
import { handleSwaps, runSwaps, saveSwapsSnapshot } from './swaps'

const CHAIN_ID = 5042
const CHAIN_KEY = 'Arc'
const PORT = Number(process.env.PORT ?? 3001)
const HOST = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')
const DIST_DIR = resolve(process.env.DIST_DIR ?? 'dist')
const LOOKBACK = 43_200 // blocks of history to keep
const CHUNK = 1_000
const SNAPSHOT_DIR = 'server/data'
const SNAPSHOT_FILE = `${SNAPSHOT_DIR}/transfers-mainnet.json`
const SNAPSHOT_EVERY_MS = 120_000
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const SERIES_BUCKETS = 48
const WALLETS_PER_RANKING = 200
const SUMMARY_TTL_MS = 10_000

// ---- RPC ------------------------------------------------------------------

const proxyChains = (process.env.RPC_PROXY_CHAINS || '').split(',')
const rpcUrl: string | undefined =
  process.env['RPC_URL_' + CHAIN_KEY] ||
  (process.env.RPC_PROXY_BASE_URL && proxyChains.indexOf(CHAIN_KEY) !== -1
    ? process.env.RPC_PROXY_BASE_URL + '/api/rpc/' + CHAIN_KEY + '?_rpc_token=' + process.env.RPC_PROXY_TOKEN
    : undefined) ||
  getChain(CHAIN_ID)?.rpcUrls[0]

if (!rpcUrl) {
  console.error('[indexer] no RPC endpoint available for Arc')
  process.exit(1)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// A public RPC endpoint throttles hard, so space calls out when it is not the provisioned proxy.
const RPC_MIN_GAP_MS = Number(process.env.RPC_MIN_GAP_MS ?? (String(rpcUrl).includes('/api/rpc/') ? 0 : 500))
let nextRpcSlot = 0
async function pace() {
  const now = Date.now()
  const at = Math.max(now, nextRpcSlot)
  nextRpcSlot = at + RPC_MIN_GAP_MS
  if (at > now) await sleep(at - now)
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    await pace()
    const res = await fetch(rpcUrl as string, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    if (res.status === 401) {
      console.error('[indexer] RPC proxy token expired. Restart the server (bun run server) to pick up the new token.')
      process.exit(1)
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after') ?? '2')
      await sleep((Number.isFinite(wait) ? wait : 2) * 1000)
      continue
    }
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`)
    const json = (await res.json()) as { result?: T; error?: { message: string } }
    if (json.error && /rate limit/i.test(json.error.message)) {
      await sleep(1500 * (attempt + 1))
      continue
    }
    if (json.error) throw new Error(json.error.message)
    return json.result as T
  }
  throw new Error('RPC rate limited')
}

// ---- State ----------------------------------------------------------------

interface Rec {
  b: number // block
  t: number // timestamp (s)
  f: string // from (lowercase)
  to: string // to (lowercase)
  v: number // amount in whole tokens
}

interface TokenState {
  symbol: string
  address: string
  recs: Rec[]
  oldest: number // lowest fully scanned block (0 = not started)
  newest: number // highest fully scanned block
}

const tokens: TokenState[] = []
const usdc = getUsdc(CHAIN_ID)
if (usdc) tokens.push({ symbol: 'USDC', address: usdc.address, recs: [], oldest: 0, newest: 0 })
const eurc = [...OFFICIAL_TOKENS.entries()].find(([, symbol]) => symbol === 'EURC')?.[0]
if (eurc) tokens.push({ symbol: 'EURC', address: eurc, recs: [], oldest: 0, newest: 0 })

let head = 0
let headTs = Math.floor(Date.now() / 1000)
let dirty = false

function loadSnapshot() {
  try {
    if (!existsSync(SNAPSHOT_FILE)) return
    const snap = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as {
      tokens?: Record<string, { oldest: number; newest: number; recs: [number, number, string, string, number][] }>
    }
    for (const tok of tokens) {
      const s = snap.tokens?.[tok.symbol]
      if (!s || !Array.isArray(s.recs)) continue
      tok.oldest = Number(s.oldest) || 0
      tok.newest = Number(s.newest) || 0
      tok.recs = s.recs.map(([b, t, f, to, v]) => ({ b, t, f, to, v }))
    }
    console.log('[indexer] resumed from snapshot')
  } catch {
    console.warn('[indexer] ignoring unreadable snapshot, starting fresh')
    for (const tok of tokens) Object.assign(tok, { recs: [], oldest: 0, newest: 0 })
  }
}

function saveSnapshot() {
  if (!dirty) return
  try {
    mkdirSync(SNAPSHOT_DIR, { recursive: true })
    const out: Record<string, unknown> = {}
    for (const tok of tokens) {
      out[tok.symbol] = {
        oldest: tok.oldest,
        newest: tok.newest,
        recs: tok.recs.map((r) => [r.b, r.t, r.f, r.to, r.v]),
      }
    }
    const tmp = `${SNAPSHOT_FILE}.tmp`
    writeFileSync(tmp, JSON.stringify({ tokens: out }))
    renameSync(tmp, SNAPSHOT_FILE)
    dirty = false
  } catch (e) {
    console.warn('[indexer] could not write snapshot', e instanceof Error ? e.message : e)
  }
}

// ---- Scanning -------------------------------------------------------------

interface RawLog {
  topics: string[]
  data: string
  blockNumber: string
  blockTimestamp?: string
}

async function scan(tok: TokenState, from: number, to: number) {
  const logs = await rpc<RawLog[]>('eth_getLogs', [
    { address: tok.address, topics: [TRANSFER_TOPIC], fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` },
  ])
  for (const l of logs) {
    if (l.topics.length < 3) continue
    const value = Number(BigInt(l.data === '0x' ? '0x0' : l.data)) / 1e6
    if (value <= 0) continue
    const b = Number(BigInt(l.blockNumber))
    const t = l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) : Math.round(headTs - (head - b) * 0.5)
    tok.recs.push({ b, t, f: `0x${l.topics[1].slice(26)}`.toLowerCase(), to: `0x${l.topics[2].slice(26)}`.toLowerCase(), v: value })
  }
  dirty = true
}

/** One unit of work for a token. Returns true when it still has backfill left. */
async function step(tok: TokenState): Promise<boolean> {
  const target = Math.max(0, head - LOOKBACK)
  if (tok.newest === 0 || head - tok.newest > LOOKBACK) {
    tok.recs = []
    const from = Math.max(0, head - CHUNK + 1)
    await scan(tok, from, head)
    tok.oldest = from
    tok.newest = head
    return tok.oldest > target
  }
  if (head > tok.newest) {
    const to = Math.min(head, tok.newest + 3 * CHUNK)
    await scan(tok, tok.newest + 1, to)
    tok.newest = to
    if (to < head) return true
  }
  if (tok.oldest > target) {
    const from = Math.max(target, tok.oldest - CHUNK)
    await scan(tok, from, tok.oldest - 1)
    tok.oldest = from
  }
  const before = tok.recs.length
  tok.recs = tok.recs.filter((r) => r.b >= target)
  if (tok.recs.length !== before) dirty = true
  return tok.oldest > target
}

async function run() {
  loadSnapshot()
  let lastSave = Date.now()
  for (;;) {
    let backfilling = false
    try {
      head = Number(BigInt(await rpc<string>('eth_blockNumber', [])))
      const block = await rpc<{ timestamp: string }>('eth_getBlockByNumber', ['latest', false])
      headTs = Number(BigInt(block.timestamp))
      for (const tok of tokens) {
        if (await step(tok)) backfilling = true
      }
    } catch (e) {
      console.warn('[indexer] scan error, retrying:', e instanceof Error ? e.message : e)
      await sleep(3000)
    }
    if (Date.now() - lastSave > SNAPSHOT_EVERY_MS) {
      saveSnapshot()
      lastSave = Date.now()
    }
    await sleep(backfilling ? 250 : 2000)
  }
}

// ---- Summaries ------------------------------------------------------------

interface WalletAgg {
  rec: number
  sent: number
  n: number
  last: number
}

const summaryCache = new Map<string, { at: number; body: unknown }>()

function summarize(tok: TokenState, rangeSeconds: number) {
  const key = `${tok.symbol}:${rangeSeconds}`
  const hit = summaryCache.get(key)
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return hit.body

  const to = Math.floor(Date.now() / 1000)
  const from = to - rangeSeconds
  const wallets = new Map<string, WalletAgg>()
  const values = new Array<number>(SERIES_BUCKETS).fill(0)
  let volume = 0
  let count = 0
  let minT = Infinity
  const touch = (a: string, t: number): WalletAgg => {
    let w = wallets.get(a)
    if (!w) {
      w = { rec: 0, sent: 0, n: 0, last: 0 }
      wallets.set(a, w)
    }
    w.n += 1
    if (t > w.last) w.last = t
    return w
  }
  for (const r of tok.recs) {
    if (r.t < minT) minT = r.t
    if (r.t < from) continue
    volume += r.v
    count += 1
    values[Math.min(SERIES_BUCKETS - 1, Math.floor(((r.t - from) / rangeSeconds) * SERIES_BUCKETS))] += r.v
    if (r.f !== '0x0000000000000000000000000000000000000000') touch(r.f, r.t).sent += r.v
    if (r.to !== '0x0000000000000000000000000000000000000000') touch(r.to, r.t).rec += r.v
  }

  const all = [...wallets.entries()]
  const pick = new Map<string, WalletAgg>()
  const take = (list: [string, WalletAgg][]) => list.slice(0, WALLETS_PER_RANKING).forEach(([a, w]) => pick.set(a, w))
  take([...all].sort((x, y) => y[1].rec + y[1].sent - (x[1].rec + x[1].sent)))
  take(all.filter(([, w]) => w.rec > w.sent).sort((x, y) => y[1].rec - y[1].sent - (x[1].rec - x[1].sent)))
  take(all.filter(([, w]) => w.rec < w.sent).sort((x, y) => x[1].rec - x[1].sent - (y[1].rec - y[1].sent)))

  const body = {
    token: tok.symbol,
    rangeSeconds,
    from,
    to,
    head,
    oldestBlock: tok.oldest,
    newestBlock: tok.newest,
    targetBlock: Math.max(0, head - LOOKBACK),
    coveredSeconds: Number.isFinite(minT) ? Math.max(0, to - Math.max(from, minT)) : 0,
    totals: { volume, count, wallets: wallets.size },
    series: { values, start: from, end: to },
    wallets: [...pick.entries()].map(([a, w]) => ({ a, rec: w.rec, sent: w.sent, n: w.n, last: w.last })),
  }
  summaryCache.set(key, { at: Date.now(), body })
  return body
}

// ---- HTTP -----------------------------------------------------------------

// Serves the built app (dist/) so one process can host the whole product. Unknown paths fall back to index.html.
async function serveStatic(pathname: string): Promise<Response | null> {
  if (!existsSync(DIST_DIR)) return null
  let rel: string
  try {
    rel = decodeURIComponent(pathname)
  } catch {
    return null
  }
  const target = resolve(join(DIST_DIR, rel === '/' ? 'index.html' : rel))
  if (target !== DIST_DIR && !target.startsWith(DIST_DIR + sep)) return null
  const file = Bun.file(target)
  const hit = (await file.exists()) && !target.endsWith(sep)
  const index = Bun.file(join(DIST_DIR, 'index.html'))
  const useFile = hit ? file : (await index.exists()) ? index : null
  if (!useFile) return null
  const immutable = hit && rel.startsWith('/assets/')
  return new Response(useFile, {
    headers: { 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' },
  })
}

const isApiPath = (pathname: string) => pathname.startsWith('/swaps/') || pathname === '/status' || pathname === '/summary'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url)
    // the browser calls /api/*; the dev proxy strips the prefix, a production host sends it as is
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) url.pathname = url.pathname.slice(4) || '/'
    // the dev proxy has already removed the prefix, so API paths are recognised by name as well
    else if (!isApiPath(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) {
      const asset = await serveStatic(url.pathname)
      if (asset) return asset
    }
    const swapResponse = handleSwaps(url)
    if (swapResponse) return swapResponse
    if (url.pathname === '/status') {
      return json({
        head,
        targetBlock: Math.max(0, head - LOOKBACK),
        tokens: tokens.map((t) => ({
          symbol: t.symbol,
          oldestBlock: t.oldest,
          newestBlock: t.newest,
          blocksRemaining: t.oldest === 0 ? null : Math.max(0, t.oldest - Math.max(0, head - LOOKBACK)),
          records: t.recs.length,
        })),
      })
    }
    if (url.pathname === '/summary') {
      const tok = tokens.find((t) => t.symbol === (url.searchParams.get('token') ?? 'USDC'))
      const range = Number(url.searchParams.get('range'))
      if (!tok) return json({ error: 'unknown token' }, 404)
      if (!Number.isFinite(range) || range < 60 || range > 24 * 3600) return json({ error: 'bad range' }, 400)
      if (tok.newest === 0) return json({ error: 'indexer warming up' }, 503)
      return json(summarize(tok, Math.floor(range)))
    }
    return json({ error: 'not found' }, 404)
  },
})

console.log(`[indexer] listening on ${HOST}:${PORT}, tokens: ${tokens.map((t) => t.symbol).join(', ')}`)
process.on('SIGINT', () => {
  saveSnapshot()
  saveSwapsSnapshot()
  process.exit(0)
})
process.on('SIGTERM', () => {
  saveSnapshot()
  saveSwapsSnapshot()
  process.exit(0)
})
void run()
void runSwaps()
