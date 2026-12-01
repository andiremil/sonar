/*
 * Browser-side swap reader for Arc mainnet (read only).
 *
 * When no data server is reachable (a static deploy), the Swaps tab runs this instead: it reads Uniswap v4
 * swap events straight from the public RPC, keeps about the last hour in memory and listens for new swaps
 * over a WebSocket. Nothing is signed or sent.
 *
 * Pools are identified from a bundled starter list (swap-pools.json) plus pools created since it was built,
 * which are looked up from Initialize events. Pools older than the list and not in it are not shown.
 */
import { getChain, getUsdc } from '@/onchain-facts'
import { recentSwaps, summarize, tokenDetail, traderBoard, walletDetail, type Ctx, type Meta, type Pool, type SwapRec } from '@/lib/swapsCore'

const CHAIN_ID = 5042
const POOL_MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951' // arc-studio-allow-onchain-literal
const USDC = (getUsdc(CHAIN_ID)?.address ?? '').toLowerCase()
const SWAP_TOPIC = '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f'
const INIT_TOPIC = '0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438'
const RPC_URL = getChain(CHAIN_ID)?.rpcUrls[0] ?? ''
const WS_URL = RPC_URL.replace(/^http/, 'ws')

const LOOKBACK = 7_200 // blocks kept in memory (about an hour)
const SWAP_SPAN = 5_000
const INIT_SPAN = 9_000
const IDS_PER_QUERY = 100
const TX_BATCH = 25
const META_BATCH = 25
const MIN_GAP_MS = 120
const CACHE_KEY = 'sonar:swaplocal:v1'

const pools = new Map<string, Pool>()
const metas = new Map<string, Meta>()
const seen = new Set<string>()
const walletList: string[] = []
const walletIdx = new Map<string, number>()
let swaps: SwapRec[] = []
let head = 0
let headTs = Math.floor(Date.now() / 1000)
const st = {
  started: false,
  ready: false,
  oldest: 0,
  newest: 0,
  discoverFrom: 0,
  discoverTo: 0,
  error: null as string | null,
}

class RangeRefused extends Error {}
class RateLimited extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let nextSlot = 0
async function pace() {
  const now = Date.now()
  const at = Math.max(now, nextSlot)
  nextSlot = at + MIN_GAP_MS
  if (at > now) await sleep(at - now)
}

async function post(body: unknown, attempts = 6): Promise<unknown> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await pace()
    const res = await fetch(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (res.status === 429) {
      await sleep(1000 * (attempt + 1))
      continue
    }
    if (res.status === 413 || res.status === 502 || res.status === 504) throw new RangeRefused(`RPC HTTP ${res.status}`)
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`)
    const parsed = (await res.json()) as unknown
    const err = Array.isArray(parsed) ? undefined : (parsed as { error?: { message: string } }).error
    if (err && /rate limit/i.test(err.message)) {
      await sleep(1000 * (attempt + 1))
      continue
    }
    return parsed
  }
  throw new RateLimited('RPC rate limited')
}

async function rpc<T>(method: string, params: unknown[], attempts = 6): Promise<T> {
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
  removed?: boolean
}

async function getLogs(topics: (string | string[] | null)[], from: number, to: number): Promise<RawLog[]> {
  try {
    return await rpc<RawLog[]>(
      'eth_getLogs',
      [{ address: POOL_MANAGER, topics, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }],
      to - from > 300 ? 2 : 6,
    )
  } catch (e) {
    if ((e instanceof RangeRefused || (e instanceof RateLimited && to - from > 300)) && to > from) {
      const mid = Math.floor((from + to) / 2)
      return [...(await getLogs(topics, from, mid)), ...(await getLogs(topics, mid + 1, to))]
    }
    throw e
  }
}

// ---- Token metadata ---------------------------------------------------------

function decodeString(hex: string): string | null {
  if (!hex || hex === '0x') return null
  const data = hex.slice(2)
  const bytes = (h: string) => new Uint8Array((h.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)))
  try {
    if (data.length === 64) return new TextDecoder().decode(bytes(data)).replace(/\0/g, '').trim() || null
    const len = parseInt(data.slice(64, 128), 16)
    return new TextDecoder().decode(bytes(data.slice(128, 128 + len * 2))).trim() || null
  } catch {
    return null
  }
}

const fallbackSymbol = (t: string) => `${t.slice(0, 6)}…${t.slice(-4)}`

async function readMetas(group: string[]) {
  const calls = group.flatMap((t, k) => [
    { jsonrpc: '2.0', id: k * 2, method: 'eth_call', params: [{ to: t, data: '0x95d89b41' }, 'latest'] },
    { jsonrpc: '2.0', id: k * 2 + 1, method: 'eth_call', params: [{ to: t, data: '0x313ce567' }, 'latest'] },
  ])
  const out = (await post(calls)) as { id: number; result?: string }[]
  const byId = new Map(out.map((o) => [o.id, o.result]))
  group.forEach((t, k) => {
    const symbol = decodeString(byId.get(k * 2) ?? '') ?? fallbackSymbol(t)
    const dec = byId.get(k * 2 + 1)
    const decimals = dec && dec !== '0x' && dec.length <= 66 ? Number(BigInt(dec)) : 18
    metas.set(t, { symbol: symbol.slice(0, 16), decimals: Number.isFinite(decimals) && decimals <= 36 ? decimals : 18 })
  })
}

async function loadMetas(tokens: string[]) {
  const need = [...new Set(tokens)].filter((t) => !metas.has(t))
  for (let i = 0; i < need.length; i += META_BATCH) {
    const group = need.slice(i, i + META_BATCH)
    try {
      await readMetas(group)
    } catch {
      for (const t of group) metas.set(t, { symbol: fallbackSymbol(t), decimals: 18 })
    }
  }
}

// ---- Registry ---------------------------------------------------------------

interface Registry {
  scannedTo: number
  pools: [string, string, boolean, number, number?][]
  metas: [string, string, number][]
}

function addRegistry(r: Registry) {
  for (const [id, token, usdcIs0, fee, born] of r.pools) if (!pools.has(id)) pools.set(id, { token, usdcIs0, fee, born: born ?? 0 })
  for (const [a, symbol, decimals] of r.metas) if (!metas.has(a)) metas.set(a, { symbol, decimals })
}

let scannedTo = 0

function saveRegistry() {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        scannedTo,
        pools: [...pools.entries()].map(([id, p]) => [id, p.token, p.usdcIs0, p.fee, p.born]),
        metas: [...metas.entries()].map(([a, m]) => [a, m.symbol, m.decimals]),
      } satisfies Registry),
    )
  } catch {
    /* storage full or blocked: the registry is rebuilt next time */
  }
}

async function loadRegistry() {
  try {
    const res = await fetch('/swap-pools.json')
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const seed = (await res.json()) as Registry
      addRegistry(seed)
      scannedTo = seed.scannedTo
    }
  } catch {
    /* no starter list: only pools discovered below are shown */
  }
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Registry | null
    if (cached && Array.isArray(cached.pools)) {
      addRegistry(cached)
      scannedTo = Math.max(scannedTo, cached.scannedTo)
    }
  } catch {
    /* ignore unreadable cache */
  }
}

// ---- Ingest -----------------------------------------------------------------

const word = (d: string, i: number) => BigInt.asIntN(256, BigInt('0x' + d.slice(2 + i * 64, 2 + (i + 1) * 64)))

async function ingest(logs: RawLog[]) {
  const fresh: { log: RawLog; pool: Pool; id: string }[] = []
  for (const l of logs) {
    if (l.removed || l.topics.length < 3) continue
    const key = `${l.transactionHash}-${parseInt(l.logIndex, 16)}`
    if (seen.has(key)) continue
    const pool = pools.get(l.topics[1])
    if (!pool) continue
    seen.add(key)
    fresh.push({ log: l, pool, id: l.topics[1] })
  }
  if (fresh.length === 0) return 0
  await loadMetas(fresh.map((f) => f.pool.token))
  for (const { log, pool, id } of fresh) {
    const a0 = word(log.data, 0)
    const a1 = word(log.data, 1)
    const usdcRaw = pool.usdcIs0 ? a0 : a1
    const tokenRaw = pool.usdcIs0 ? a1 : a0
    const u = Number(usdcRaw) / 1e6
    const x = Number(tokenRaw) / 10 ** (metas.get(pool.token)?.decimals ?? 18)
    if (u === 0 || x === 0) continue
    const b = parseInt(log.blockNumber, 16)
    swaps.push({
      b,
      i: parseInt(log.logIndex, 16),
      t: log.blockTimestamp ? parseInt(log.blockTimestamp, 16) : Math.round(headTs - (head - b) * 0.5),
      h: log.transactionHash,
      p: id,
      u,
      x,
      px: Math.abs(u / x),
      w: -1,
    })
  }
  return fresh.length
}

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

/** Finds who sent each swap transaction (newest first, a limited number per call). */
async function resolveTraders(limit: number) {
  const pending = swaps.filter((s) => s.w === -1).sort((a, b) => b.b - a.b)
  const hashes: string[] = []
  const wanted = new Set<string>()
  for (const s of pending) {
    if (wanted.has(s.h)) continue
    wanted.add(s.h)
    hashes.push(s.h)
    if (hashes.length >= limit) break
  }
  for (let i = 0; i < hashes.length; i += TX_BATCH) {
    const group = hashes.slice(i, i + TX_BATCH)
    try {
      const out = (await post(group.map((h, k) => ({ jsonrpc: '2.0', id: k, method: 'eth_getTransactionByHash', params: [h] })), 3)) as {
        id: number
        result?: { from: string } | null
      }[]
      const from = new Map<string, number>()
      for (const o of out) {
        if (o.result === undefined) continue
        from.set(group[o.id], o.result ? walletId(o.result.from) : -2)
      }
      // apply each batch right away so a later failure does not lose what was already found
      for (const s of swaps) {
        if (s.w !== -1) continue
        const w = from.get(s.h)
        if (w !== undefined) s.w = w
      }
    } catch (e) {
      console.warn('[sonar] could not look up swap senders yet', e instanceof Error ? e.message : e)
      return
    }
  }
}

let tradersStarted = false

/** Keeps looking up who sent new swaps, a little at a time, so a throttled node never blocks the page. */
async function traderLoop() {
  if (tradersStarted) return
  tradersStarted = true
  for (;;) {
    await resolveTraders(100)
    await sleep(swaps.some((s) => s.w === -1) ? 3_000 : 12_000)
  }
}

// ---- Scanning ---------------------------------------------------------------

async function scanRange(from: number, to: number, ids: string[]) {
  for (let lo = from; lo <= to; lo += SWAP_SPAN) {
    const hi = Math.min(to, lo + SWAP_SPAN - 1)
    for (let i = 0; i < ids.length; i += IDS_PER_QUERY) {
      await ingest(await getLogs([SWAP_TOPIC, ids.slice(i, i + IDS_PER_QUERY)], lo, hi))
    }
  }
}

async function refreshHead() {
  head = Number(BigInt(await rpc<string>('eth_blockNumber', [])))
  const block = await rpc<{ timestamp: string }>('eth_getBlockByNumber', ['latest', false])
  headTs = Number(BigInt(block.timestamp))
}

const topicAddress = (t: string) => `0x${t.slice(26)}`.toLowerCase()
const padAddress = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`

function addInit(l: RawLog): string | null {
  if (l.topics.length < 4) return null
  const id = l.topics[1]
  const c0 = topicAddress(l.topics[2])
  const c1 = topicAddress(l.topics[3])
  if (pools.has(id) || (c0 !== USDC && c1 !== USDC)) return null
  pools.set(id, { token: c0 === USDC ? c1 : c0, usdcIs0: c0 === USDC, fee: parseInt(l.data.slice(2, 66), 16), born: parseInt(l.blockNumber, 16) })
  return id
}

/** Looks for USDC pools created since the starter list was built, then reads their swaps in the window. */
async function discoverPools() {
  if (scannedTo === 0 || head - scannedTo > 3_000_000) scannedTo = Math.max(0, head - 200_000)
  st.discoverFrom = scannedTo + 1
  st.discoverTo = head
  for (let lo = scannedTo + 1; lo <= head; lo += INIT_SPAN) {
    const hi = Math.min(head, lo + INIT_SPAN - 1)
    const found: string[] = []
    for (const topics of [
      [INIT_TOPIC, null, padAddress(USDC)],
      [INIT_TOPIC, null, null, padAddress(USDC)],
    ]) {
      for (const l of await getLogs(topics, lo, hi)) {
        const id = addInit(l)
        if (id) found.push(id)
      }
    }
    scannedTo = hi
    st.discoverFrom = hi + 1
    if (found.length > 0) {
      if (st.newest > 0) await scanRange(st.oldest, st.newest, found)
      saveRegistry()
    }
  }
  saveRegistry()
}

// ---- Live feed --------------------------------------------------------------

let buffer: RawLog[] = []
let flushTimer: ReturnType<typeof setTimeout> | undefined
let liveStarted = false

function connectLive() {
  if (!WS_URL.startsWith('ws')) return
  let kinds = new Map<string, 'swap' | 'init'>()
  const ws = new WebSocket(WS_URL)
  ws.onopen = () => {
    kinds = new Map()
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_subscribe', params: ['logs', { address: POOL_MANAGER, topics: [SWAP_TOPIC] }] }))
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_subscribe', params: ['logs', { address: POOL_MANAGER, topics: [INIT_TOPIC] }] }))
  }
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: string; params?: { subscription: string; result: RawLog } }
      if (msg.id === 1 && msg.result) kinds.set(msg.result, 'swap')
      if (msg.id === 2 && msg.result) kinds.set(msg.result, 'init')
      const p = msg.params
      if (!p) return
      const kind = kinds.get(p.subscription)
      if (kind === 'init') addInit(p.result)
      else if (kind === 'swap') {
        buffer.push(p.result)
        flushTimer ??= setTimeout(() => {
          flushTimer = undefined
          const batch = buffer
          buffer = []
          void ingest(batch).then((n) => {
            if (n > 0) for (const l of batch) head = Math.max(head, parseInt(l.blockNumber, 16))
          })
        }, 400)
      }
    } catch {
      /* ignore malformed frames */
    }
  }
  ws.onclose = () => setTimeout(connectLive, 3000)
  ws.onerror = () => ws.close()
}

// ---- Run --------------------------------------------------------------------

async function run() {
  try {
    await loadRegistry()
    await refreshHead()
    const target = Math.max(0, head - LOOKBACK)
    const ids = [...pools.keys()]
    // newest slice first so the page has data right away, then fill backwards
    let hi = head
    st.newest = head
    st.oldest = head + 1
    while (hi >= target) {
      const lo = Math.max(target, hi - SWAP_SPAN + 1)
      await scanRange(lo, hi, ids)
      st.oldest = lo
      st.ready = true
      hi = lo - 1
    }
    if (!liveStarted) {
      liveStarted = true
      connectLive()
    }
    void traderLoop()
    void discoverPools().catch(() => undefined)
    for (;;) {
      await sleep(15_000)
      await refreshHead()
      if (head > st.newest) {
        await scanRange(st.newest + 1, head, [...pools.keys()])
        st.newest = head
      }
      const cut = head - LOOKBACK
      swaps = swaps.filter((s) => s.b >= cut)
      st.oldest = Math.max(st.oldest, cut)
    }
  } catch (e) {
    st.error = e instanceof Error ? e.message : String(e)
    console.warn('[sonar] swap reader error, retrying', st.error)
    await sleep(10_000)
    void run()
  }
}

export function startLocalSwaps() {
  if (st.started) return
  st.started = true
  void run()
}

// ---- Response handling (mirrors the data server's /swaps/* routes) ------------

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const ctx = (): Ctx => ({ swaps, pools, metas, walletList, head, headTs })

export function handleLocalSwaps(url: URL): Response {
  if (url.pathname === '/api/swaps/status') {
    return json({
      ready: st.ready,
      head,
      chainId: CHAIN_ID,
      source: 'browser',
      swapsOldestBlock: st.oldest,
      swapsNewestBlock: st.newest,
      swapsBlocksRemaining: st.oldest === 0 ? null : Math.max(0, st.oldest - Math.max(0, head - LOOKBACK)),
      poolScanBlocksRemaining: st.discoverTo === 0 ? null : Math.max(0, st.discoverTo - st.discoverFrom + 1),
      usdcPools: pools.size,
      swaps: swaps.length,
      tradersKnown: swaps.length === 0 ? 0 : swaps.filter((x) => x.w >= 0).length / swaps.length,
    })
  }
  if (!st.ready) return json({ error: 'swap reader warming up' }, 503)
  if (url.pathname === '/api/swaps/summary') {
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!Number.isFinite(range) || range < 60 || range > 24 * 3600) return json({ error: 'bad range' }, 400)
    return json(summarize(ctx(), range))
  }
  if (url.pathname === '/api/swaps/recent') {
    const limit = Math.min(200, Math.max(1, Math.floor(Number(url.searchParams.get('limit') ?? '80'))))
    const token = url.searchParams.get('token')?.toLowerCase()
    return json(recentSwaps(ctx(), { limit, token, fakes: url.searchParams.get('fakes') === '1' }))
  }
  if (url.pathname === '/api/swaps/token') {
    const address = (url.searchParams.get('address') ?? '').toLowerCase()
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!/^0x[0-9a-f]{40}$/.test(address) || !Number.isFinite(range) || range < 60 || range > 24 * 3600) {
      return json({ error: 'bad request' }, 400)
    }
    return json(tokenDetail(ctx(), address, range))
  }
  if (url.pathname === '/api/swaps/traders') {
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!Number.isFinite(range) || range < 60 || range > 24 * 3600) return json({ error: 'bad range' }, 400)
    return json(traderBoard(ctx(), range))
  }
  if (url.pathname === '/api/swaps/wallet') {
    const address = (url.searchParams.get('address') ?? '').toLowerCase()
    const range = Math.floor(Number(url.searchParams.get('range')))
    if (!/^0x[0-9a-f]{40}$/.test(address) || !Number.isFinite(range) || range < 60 || range > 24 * 3600) {
      return json({ error: 'bad request' }, 400)
    }
    return json(walletDetail(ctx(), address, range))
  }
  return json({ error: 'not found' }, 404)
}
