/**
 * Read-only swap indexer for Uniswap v4 on Arc mainnet (chain 5042).
 *
 * It only reads logs and calls view functions. It never signs, sends transactions or holds keys.
 * Valued pools are the ones paired with USDC: volume is the USDC side of each swap.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { toEventSelector } from 'viem'
import { getChain, getUsdc } from '../src/onchain-facts'
import { recentSwaps, summarize, tokenDetail, traderBoard, walletDetail, type Ctx, type Meta, type Pool, type SwapRec } from '../src/lib/swapsCore'

const CHAIN_ID = 5042
const CHAIN_KEY = 'Arc'
// Uniswap v4 PoolManager on Arc mainnet, from the Uniswap-on-Arc deployment reference. Its code is checked at startup. // arc-studio-allow-onchain-literal
const POOL_MANAGER = '0x8366a39CC670B4001A1121B8F6A443A643e40951'.toLowerCase() // arc-studio-allow-onchain-literal
const USDC = (getUsdc(CHAIN_ID)?.address ?? '').toLowerCase()
const ZERO = '0x0000000000000000000000000000000000000000'

const LOOKBACK = 43_200 // blocks of swaps to keep (about 6 hours at the observed block time)
const SWAP_SPAN = 5_000
const RESOLVE_SPAN = 500_000
const RESOLVE_IDS = 100
const MAX_BACK = 3_000_000 // never look further back than this for a pool's creation (about 17 days)
const SEED_FILE = 'server/seed/pools.json'
const BATCH = 25
const SNAPSHOT_DIR = 'server/data'
const SNAPSHOT_FILE = `${SNAPSHOT_DIR}/swaps.json`
const SNAPSHOT_EVERY_MS = 120_000
const TX_BATCH = 50
const TX_PER_TICK = 400
const SUMMARY_TTL_MS = 2_000

const INIT_TOPIC = toEventSelector(
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
)
const SWAP_TOPIC = toEventSelector(
  'event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)',
)

// ---- RPC ------------------------------------------------------------------

const proxyChains = (process.env.RPC_PROXY_CHAINS || '').split(',')
const rpcUrl: string | undefined =
  process.env['RPC_URL_' + CHAIN_KEY] ||
  (process.env.RPC_PROXY_BASE_URL && proxyChains.indexOf(CHAIN_KEY) !== -1
    ? process.env.RPC_PROXY_BASE_URL + '/api/rpc/' + CHAIN_KEY + '?_rpc_token=' + process.env.RPC_PROXY_TOKEN
    : undefined) ||
  getChain(CHAIN_ID)?.rpcUrls[0]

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

class RangeRefused extends Error {}
class RateLimited extends Error {}

async function post(body: unknown, attempts = 8): Promise<unknown> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await pace()
    const res = await fetch(rpcUrl as string, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (res.status === 401) {
      console.error('[swaps] RPC proxy token expired. Restart the server (bun run server) to pick up the new token.')
      process.exit(1)
    }
    if (res.status === 429) {
      await sleep(Number(res.headers.get('retry-after') ?? '2') * 1000 || 2000)
      continue
    }
    if (res.status === 413 || res.status === 502 || res.status === 504) throw new RangeRefused(`RPC HTTP ${res.status}`)
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`)
    const parsed = (await res.json()) as unknown
    const err = Array.isArray(parsed) ? undefined : (parsed as { error?: { message: string } }).error
    if (err && /rate limit/i.test(err.message)) {
      await sleep(1500 * (attempt + 1))
      continue
    }
    return parsed
  }
  throw new RateLimited('RPC rate limited')
}

async function rpc<T>(method: string, params: unknown[], attempts = 8): Promise<T> {
  const out = (await post({ jsonrpc: '2.0', id: 1, method, params }, attempts)) as { result?: T; error?: { message: string } }
  if (out.error) {
    if (/range|too large|more than|limit/i.test(out.error.message)) throw new RangeRefused(out.error.message)
    throw new Error(out.error.message)
  }
  return out.result as T
}

interface RawLog {
  topics: string[]
  data: string
  blockNumber: string
  blockTimestamp?: string
  transactionHash: string
  logIndex: string
}

/** getLogs that splits the block range in half when the node refuses it. */
async function getLogs(topic: string, from: number, to: number, ids?: string[]): Promise<RawLog[]> {
  try {
    return await rpc<RawLog[]>(
      'eth_getLogs',
      [
        {
          address: POOL_MANAGER,
          topics: ids ? [topic, ids] : [topic],
          fromBlock: `0x${from.toString(16)}`,
          toBlock: `0x${to.toString(16)}`,
        },
      ],
      to - from > 300 ? 2 : 8,
    )
  } catch (e) {
    // a wide query that a node refuses, or throttles as too costly, is retried as two narrower ones
    if ((e instanceof RangeRefused || (e instanceof RateLimited && to - from > 300)) && to > from) {
      const mid = Math.floor((from + to) / 2)
      return [...(await getLogs(topic, from, mid, ids)), ...(await getLogs(topic, mid + 1, to, ids))]
    }
    throw e
  }
}

// ---- State ----------------------------------------------------------------

const pools = new Map<string, Pool>()
// pool ids that are not paired with USDC, so they are never valued and never looked up again
const ignored = new Set<string>()
const metas = new Map<string, Meta>()
let swaps: SwapRec[] = []
// wallet addresses are stored once and swaps point at them by index
const walletList: string[] = []
const walletIdx = new Map<string, number>()
function walletId(address: string): number {
  const a = address.toLowerCase()
  let i = walletIdx.get(a)
  if (i === undefined) {
    i = walletList.length
    walletList.push(a)
    walletIdx.set(a, i)
  }
  return i
}
let head = 0
let headTs = Math.floor(Date.now() / 1000)
const st = { initFrom: 0, swapsOldest: 0, swapsNewest: 0, ready: false, dirty: false }

// A fresh install has no snapshot, so start from the bundled registry of known pools. It saves a new
// host from searching the whole chain history for old pools (which a public RPC would make very slow).
function loadSeed() {
  try {
    if (!existsSync(SEED_FILE)) return
    const seed = JSON.parse(readFileSync(SEED_FILE, 'utf8')) as {
      pools: [string, string, boolean, number, number?][]
      metas: [string, string, number][]
    }
    for (const [id, token, usdcIs0, fee, born] of seed.pools) pools.set(id, { token, usdcIs0, fee, born: born ?? 0 })
    for (const [a, symbol, decimals] of seed.metas) metas.set(a, { symbol, decimals })
    console.log(`[swaps] seeded with ${pools.size} known pools`)
  } catch {
    console.warn('[swaps] ignoring unreadable seed')
  }
}

function loadSnapshot() {
  try {
    if (!existsSync(SNAPSHOT_FILE)) {
      loadSeed()
      return
    }
    const s = JSON.parse(readFileSync(SNAPSHOT_FILE, 'utf8')) as {
      st: { initFrom: number; swapsOldest: number; swapsNewest: number }
      ignored?: string[]
      pools: [string, string, boolean, number, number?][]
      metas: [string, string, number][]
      swaps: [number, number, number, string, string, number, number, number?][]
      wallets?: string[]
    }
    Object.assign(st, s.st, { ready: false, dirty: false })
    for (const [id, token, usdcIs0, fee, born] of s.pools) pools.set(id, { token, usdcIs0, fee, born: born ?? 0 })
    for (const id of s.ignored ?? []) ignored.add(id)
    for (const [a, symbol, decimals] of s.metas) metas.set(a, { symbol, decimals })
    for (const a of s.wallets ?? []) walletId(a)
    swaps = s.swaps.map(([b, i, t, h, p, u, x, w]) => ({ b, i, t, h, p, u, x, px: x === 0 ? 0 : Math.abs(u / x), w: w ?? -1 }))
    console.log(`[swaps] resumed: ${pools.size} USDC pools, ${swaps.length} swaps`)
  } catch {
    console.warn('[swaps] ignoring unreadable snapshot, starting fresh')
    pools.clear()
    ignored.clear()
    metas.clear()
    swaps = []
    walletList.length = 0
    walletIdx.clear()
    Object.assign(st, { initFrom: 0, swapsOldest: 0, swapsNewest: 0 })
  }
}

export function saveSwapsSnapshot() {
  if (!st.dirty) return
  try {
    mkdirSync(SNAPSHOT_DIR, { recursive: true })
    const body = {
      st: { initFrom: st.initFrom, swapsOldest: st.swapsOldest, swapsNewest: st.swapsNewest },
      ignored: [...ignored],
      pools: [...pools.entries()].map(([id, p]) => [id, p.token, p.usdcIs0, p.fee, p.born]),
      metas: [...metas.entries()].map(([a, m]) => [a, m.symbol, m.decimals]),
      wallets: walletList,
      swaps: swaps.map((s) => [s.b, s.i, s.t, s.h, s.p, s.u, s.x, s.w]),
    }
    const tmp = `${SNAPSHOT_FILE}.tmp`
    writeFileSync(tmp, JSON.stringify(body))
    renameSync(tmp, SNAPSHOT_FILE)
    st.dirty = false
  } catch (e) {
    console.warn('[swaps] could not write snapshot', e instanceof Error ? e.message : e)
  }
}

// ---- Token metadata -------------------------------------------------------

function decodeString(hex: string): string | null {
  if (!hex || hex === '0x') return null
  const data = hex.slice(2)
  try {
    if (data.length === 64) return Buffer.from(data, 'hex').toString('utf8').replace(/\0/g, '').trim() || null
    const len = parseInt(data.slice(64, 128), 16)
    return Buffer.from(data.slice(128, 128 + len * 2), 'hex').toString('utf8').trim() || null
  } catch {
    return null
  }
}

function fallbackMeta(t: string): Meta {
  return { symbol: `${t.slice(0, 6)}…${t.slice(-4)}`, decimals: 18 }
}

/** Reads symbol() and decimals() for a group of tokens in one batch. Throws if the batch fails. */
async function readMetas(group: string[]) {
  const calls = group.flatMap((t, k) => [
    { jsonrpc: '2.0', id: k * 2, method: 'eth_call', params: [{ to: t, data: '0x95d89b41' }, 'latest'] },
    { jsonrpc: '2.0', id: k * 2 + 1, method: 'eth_call', params: [{ to: t, data: '0x313ce567' }, 'latest'] },
  ])
  const out = (await post(calls)) as { id: number; result?: string }[]
  const byId = new Map(out.map((o) => [o.id, o.result]))
  group.forEach((t, k) => {
    const symbol = decodeString(byId.get(k * 2) ?? '') ?? fallbackMeta(t).symbol
    const dec = byId.get(k * 2 + 1)
    const decimals = dec && dec !== '0x' && dec.length <= 66 ? Number(BigInt(dec)) : 18
    metas.set(t, { symbol: symbol.slice(0, 16), decimals: Number.isFinite(decimals) && decimals <= 36 ? decimals : 18 })
  })
}

async function loadMetas(tokens: string[]) {
  const todo = tokens.filter((t) => !metas.has(t))
  for (let i = 0; i < todo.length; i += BATCH) {
    const group = todo.slice(i, i + BATCH)
    try {
      await readMetas(group)
    } catch {
      // a hostile token can return a huge payload and break the whole batch: read one by one
      for (const t of group) {
        try {
          await readMetas([t])
        } catch {
          metas.set(t, fallbackMeta(t))
        }
      }
    }
    st.dirty = true
  }
}

// ---- Scanning -------------------------------------------------------------

/**
 * Looks up the pool keys (Initialize events) for pool ids seen in swaps. It walks back from the chain head
 * in large spans and stops as soon as every id is found, so recently created pools cost one request.
 */
async function resolvePools(ids: string[]) {
  const remaining = new Set(ids)
  let hi = head
  const floor = Math.max(st.initFrom, head - MAX_BACK)
  while (remaining.size > 0 && hi >= floor) {
    const lo = Math.max(floor, hi - RESOLVE_SPAN + 1)
    const list = [...remaining]
    for (let i = 0; i < list.length; i += RESOLVE_IDS) {
      const logs = await getLogs(INIT_TOPIC, lo, hi, list.slice(i, i + RESOLVE_IDS))
      for (const l of logs) {
        if (l.topics.length < 4 || !remaining.has(l.topics[1])) continue
        remaining.delete(l.topics[1])
        const c0 = `0x${l.topics[2].slice(26)}`.toLowerCase()
        const c1 = `0x${l.topics[3].slice(26)}`.toLowerCase()
        if ((c0 !== USDC && c1 !== USDC) || c0 === ZERO || c1 === ZERO) {
          ignored.add(l.topics[1])
          continue
        }
        pools.set(l.topics[1], {
          token: c0 === USDC ? c1 : c0,
          usdcIs0: c0 === USDC,
          fee: parseInt(l.data.slice(2, 66), 16),
          born: Number(BigInt(l.blockNumber)),
        })
      }
    }
    hi = lo - 1
  }
  // not found anywhere: do not look it up again
  for (const id of remaining) ignored.add(id)
  st.dirty = true
}

function word(d: string, i: number): bigint {
  return BigInt.asIntN(256, BigInt('0x' + d.slice(2 + i * 64, 2 + (i + 1) * 64)))
}

async function scanSwaps(from: number, to: number) {
  const logs = await getLogs(SWAP_TOPIC, from, to)
  const unknown = new Set<string>()
  for (const l of logs) if (!pools.has(l.topics[1]) && !ignored.has(l.topics[1])) unknown.add(l.topics[1])
  if (unknown.size > 0) await resolvePools([...unknown])
  // token names and decimals are only needed for tokens that actually traded
  const need = new Set<string>()
  for (const l of logs) {
    const p = pools.get(l.topics[1])
    if (p && !metas.has(p.token)) need.add(p.token)
  }
  if (need.size > 0) await loadMetas([...need])
  for (const l of logs) {
    const p = pools.get(l.topics[1])
    if (!p) continue
    const meta = metas.get(p.token)
    if (!meta) continue
    const a0 = word(l.data, 0)
    const a1 = word(l.data, 1)
    const u = Number(p.usdcIs0 ? a0 : a1) / 1e6
    const x = Number(p.usdcIs0 ? a1 : a0) / 10 ** meta.decimals
    if (u === 0 || x === 0) continue
    const b = Number(BigInt(l.blockNumber))
    const t = l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) : Math.round(headTs - (head - b) * 0.5)
    swaps.push({ b, i: Number(BigInt(l.logIndex)), t, h: l.transactionHash, p: l.topics[1], u, x, px: Math.abs(u / x), w: -1 })
  }
  st.dirty = true
}

/**
 * Finds who sent each swap transaction. The Swap event only names the router, so the trader is the sender of
 * the transaction. Newest swaps are looked up first. Returns true while swaps are still waiting.
 */
async function resolveTraders(limit: number): Promise<boolean> {
  const pending = swaps.filter((x) => x.w === -1).sort((a, b) => b.b - a.b)
  if (pending.length === 0) return false
  const hashes: string[] = []
  const seen = new Set<string>()
  for (const x of pending) {
    if (seen.has(x.h)) continue
    seen.add(x.h)
    hashes.push(x.h)
    if (hashes.length >= limit) break
  }
  const from = new Map<string, number>()
  for (let i = 0; i < hashes.length; i += TX_BATCH) {
    const group = hashes.slice(i, i + TX_BATCH)
    const calls = group.map((h, k) => ({ jsonrpc: '2.0', id: k, method: 'eth_getTransactionByHash', params: [h] }))
    const out = (await post(calls)) as { id: number; result?: { from?: string } | null }[]
    for (const o of out) {
      const h = group[o.id]
      if (h === undefined || o.result === undefined) continue // no answer: try again later
      from.set(h, o.result?.from ? walletId(o.result.from) : -2)
    }
  }
  for (const x of swaps) {
    if (x.w !== -1) continue
    const w = from.get(x.h)
    if (w !== undefined) x.w = w
  }
  st.dirty = true
  return pending.length > hashes.length || swaps.some((x) => x.w === -1)
}

/** Fills in the creation block of pools that traded recently but were stored before creation times were kept. */
async function fillBorn() {
  const active = new Set<string>()
  for (const x of swaps) active.add(x.p)
  const need = [...active].filter((id) => pools.get(id)?.born === 0).slice(0, 60)
  if (need.length === 0) return
  const remaining = new Set(need)
  let hi = head
  while (remaining.size > 0 && hi >= st.initFrom) {
    const lo = Math.max(st.initFrom, hi - RESOLVE_SPAN + 1)
    const logs = await getLogs(INIT_TOPIC, lo, hi, [...remaining])
    for (const l of logs) {
      const pool = pools.get(l.topics[1])
      if (pool && remaining.delete(l.topics[1])) pool.born = Number(BigInt(l.blockNumber))
    }
    hi = lo - 1
  }
  for (const id of remaining) {
    const pool = pools.get(id)
    if (pool) pool.born = -1
  }
  st.dirty = true
}

/** One unit of work. Returns true while there is more backfill or catch-up to do. */
async function step(): Promise<boolean> {
  head = Number(BigInt(await rpc<string>('eth_blockNumber', [])))
  const block = await rpc<{ timestamp: string }>('eth_getBlockByNumber', ['latest', false])
  headTs = Number(BigInt(block.timestamp))
  const target = Math.max(0, head - LOOKBACK)

  if (st.initFrom === 0) {
    const code = await rpc<string>('eth_getCode', [POOL_MANAGER, 'latest'])
    if (code === '0x') {
      console.error('[swaps] the Uniswap v4 PoolManager has no code at the expected address. Stopping swap indexing.')
      st.initFrom = -1
    } else {
      st.initFrom = 1 // pool lookups are bounded by MAX_BACK, so the exact deployment block is not needed
    }
  }
  if (st.initFrom < 0) return false
  if (st.swapsNewest === 0 || head - st.swapsNewest > LOOKBACK) {
    swaps = []
    const from = Math.max(0, head - SWAP_SPAN + 1)
    await scanSwaps(from, head)
    st.swapsOldest = from
    st.swapsNewest = head
  } else if (head > st.swapsNewest) {
    const to = Math.min(head, st.swapsNewest + SWAP_SPAN)
    await scanSwaps(st.swapsNewest + 1, to)
    st.swapsNewest = to
    if (to < head) return true
  }
  if (st.swapsOldest > target) {
    const from = Math.max(target, st.swapsOldest - SWAP_SPAN)
    await scanSwaps(from, st.swapsOldest - 1)
    st.swapsOldest = from
  }
  const before = swaps.length
  swaps = swaps.filter((s) => s.b >= target)
  if (swaps.length !== before) st.dirty = true
  st.ready = true
  return st.swapsOldest > target
}

export async function runSwaps() {
  if (!rpcUrl || !USDC) {
    console.error('[swaps] no RPC endpoint or USDC address for Arc mainnet')
    return
  }
  loadSnapshot()
  let lastSave = Date.now()
  for (;;) {
    let more = false
    try {
      more = await step()
      if (await resolveTraders(TX_PER_TICK)) more = true
      await fillBorn()
      if (st.initFrom < 0) return
    } catch (e) {
      console.warn('[swaps] scan error, retrying:', e instanceof Error ? e.message : e)
      await sleep(3000)
    }
    if (Date.now() - lastSave > SNAPSHOT_EVERY_MS) {
      saveSwapsSnapshot()
      lastSave = Date.now()
    }
    await sleep(more ? 150 : 1500)
  }
}

// ---- API ------------------------------------------------------------------

const cache = new Map<string, { at: number; body: unknown }>()
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const ctx = (): Ctx => ({ swaps, pools, metas, walletList, head, headTs })

export function handleSwaps(url: URL): Response | null {
  if (!url.pathname.startsWith('/swaps/')) return null
  const target = Math.max(0, head - LOOKBACK)
  if (url.pathname === '/swaps/status') {
    return json({
      ready: st.ready,
      head,
      chainId: CHAIN_ID,
      swapsOldestBlock: st.swapsOldest,
      swapsNewestBlock: st.swapsNewest,
      swapsBlocksRemaining: st.swapsOldest === 0 ? null : Math.max(0, st.swapsOldest - target),
      usdcPools: pools.size,
      swaps: swaps.length,
      tradersKnown: swaps.length === 0 ? 0 : swaps.filter((x) => x.w >= 0).length / swaps.length,
    })
  }
  if (!st.ready) return json({ error: 'swap indexer warming up' }, 503)
  if (url.pathname === '/swaps/summary') {
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!Number.isFinite(range) || range < 60 || range > 24 * 3600) return json({ error: 'bad range' }, 400)
    const key = `s:${range}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) return json(hit.body)
    const body = summarize(ctx(), range)
    cache.set(key, { at: Date.now(), body })
    return json(body)
  }
  if (url.pathname === '/swaps/recent') {
    const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') ?? '80'))))
    const token = url.searchParams.get('token')?.toLowerCase()
    return json(recentSwaps(ctx(), { limit, token, fakes: url.searchParams.get('fakes') === '1' }))
  }
  if (url.pathname === '/swaps/token') {
    const address = (url.searchParams.get('address') ?? '').toLowerCase()
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!/^0x[0-9a-f]{40}$/.test(address) || !Number.isFinite(range) || range < 60 || range > 24 * 3600) {
      return json({ error: 'bad request' }, 400)
    }
    return json(tokenDetail(ctx(), address, range))
  }
  if (url.pathname === '/swaps/traders') {
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!Number.isFinite(range) || range < 60 || range > 24 * 3600) return json({ error: 'bad range' }, 400)
    return json(traderBoard(ctx(), range))
  }
  if (url.pathname === '/swaps/wallet') {
    const address = (url.searchParams.get('address') ?? '').toLowerCase()
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!/^0x[0-9a-f]{40}$/.test(address) || !Number.isFinite(range) || range < 60 || range > 24 * 3600) {
      return json({ error: 'bad request' }, 400)
    }
    return json(walletDetail(ctx(), address, range))
  }
  return json({ error: 'not found' }, 404)
}
