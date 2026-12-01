import { useCallback, useEffect, useRef, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { ARC } from '@/lib/chain'
import { getAddress, type Hex } from 'viem'
import type { FlowTransfer } from '@/lib/stats'
import type { FlowToken } from '@/lib/tokens'

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const LOOKBACK_BLOCKS = 2000n
const OLDER_STEP = 4000n
const MAX_WINDOW = 30000n
const MAX_GAP = 6000n
const CHUNK = 2000n
// First paint: a small slice of the newest blocks arrives fast, then the rest of the window fills in behind it.
const QUICK_BLOCKS = 150n
const BACKFILL_CHUNK = 500n
// When the first window holds no transfers, look this many steps further back so the page can say when the last one happened.
const WIDEN_STEPS = 4
const POLL_MS = 4000
// With a live WebSocket the poll only reconciles gaps, so it can be slow.
const POLL_WS_MS = 15000
const MAX_BACKOFF_MS = 30000
const FLUSH_MS = 400
const WS_URL = ARC.rpcUrls.default.webSocket?.[0]
const MAX_KEPT = 12000
const CACHE_KEPT = 2500

type Client = NonNullable<ReturnType<typeof usePublicClient>>

interface RawLog {
  topics: Hex[]
  data: Hex
  blockNumber: Hex
  blockTimestamp?: Hex
  transactionHash: Hex
  logIndex: Hex
}

interface Data {
  transfers: FlowTransfer[]
  start: bigint | null
  scanned: bigint | null
}

interface CacheShape {
  start: string
  scanned: string
  transfers: { id: string; hash: Hex; block: string; ts: number; from: Hex; to: Hex; value: string }[]
}

export interface FlowState {
  transfers: FlowTransfer[]
  head: bigint | null
  startBlock: bigint | null
  scannedTo: bigint | null
  status: 'loading' | 'live' | 'error'
  error: string | null
  loadingOlder: boolean
  /** Ids of transfers that arrived in the latest update (used to highlight new rows). */
  freshIds: Set<string>
  /** True while the WebSocket subscription is delivering transfers as they happen. */
  realtime: boolean
  /** True once the first slice of recent blocks has been read, so an empty list is a fact and not a wait. */
  firstLoadDone: boolean
  /** True while the rest of the recent window is still being filled in. */
  scanning: boolean
}

export interface FlowApi extends FlowState {
  loadOlder: () => Promise<void>
  canLoadOlder: boolean
}

const cacheKey = (symbol: string) => `arcpulse:flow:v2:${symbol}`

function readCache(symbol: string): Data | null {
  try {
    const raw = localStorage.getItem(cacheKey(symbol))
    if (!raw) return null
    const c = JSON.parse(raw) as CacheShape
    return {
      start: BigInt(c.start),
      scanned: BigInt(c.scanned),
      transfers: c.transfers.map((t) => ({
        id: t.id,
        hash: t.hash,
        block: BigInt(t.block),
        ts: t.ts,
        from: t.from,
        to: t.to,
        value: BigInt(t.value),
      })),
    }
  } catch {
    return null
  }
}

function writeCache(symbol: string, d: Data) {
  if (d.scanned === null || d.start === null) return
  const kept = d.transfers.slice(0, CACHE_KEPT)
  const truncated = d.transfers.length > kept.length
  const oldest = kept.length ? kept[kept.length - 1].block : d.start
  const payload: CacheShape = {
    start: (truncated ? oldest : d.start).toString(),
    scanned: d.scanned.toString(),
    transfers: kept.map((t) => ({
      id: t.id,
      hash: t.hash,
      block: t.block.toString(),
      ts: t.ts,
      from: t.from,
      to: t.to,
      value: t.value.toString(),
    })),
  }
  try {
    localStorage.setItem(cacheKey(symbol), JSON.stringify(payload))
  } catch {
    // storage full or unavailable: the cache is optional
  }
}

const topicToAddress = (topic: Hex): `0x${string}` => getAddress(`0x${topic.slice(26)}`)

async function fetchRange(client: Client, token: FlowToken, from: bigint, to: bigint, depth = 0): Promise<FlowTransfer[]> {
  let logs: RawLog[]
  try {
    logs = (await client.request({
      method: 'eth_getLogs',
      params: [
        {
          address: token.address,
          topics: [TRANSFER_TOPIC],
          fromBlock: `0x${from.toString(16)}`,
          toBlock: `0x${to.toString(16)}`,
        },
      ],
    })) as unknown as RawLog[]
  } catch (e) {
    // a public node can refuse a wide or busy range, so retry it as two narrower ones
    if (depth < 4 && to - from > 100n) {
      const mid = (from + to) / 2n
      const left = await fetchRange(client, token, from, mid, depth + 1)
      const right = await fetchRange(client, token, mid + 1n, to, depth + 1)
      return [...left, ...right]
    }
    throw e
  }
  const out: FlowTransfer[] = []
  for (const l of logs) {
    if (l.topics.length < 3) continue
    out.push({
      id: `${l.transactionHash}-${BigInt(l.logIndex).toString()}`,
      hash: l.transactionHash,
      block: BigInt(l.blockNumber),
      ts: l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) : Math.floor(Date.now() / 1000),
      from: topicToAddress(l.topics[1]),
      to: topicToAddress(l.topics[2]),
      value: BigInt(l.data === '0x' ? '0x0' : l.data),
    })
  }
  return out
}

async function scan(
  client: Client,
  token: FlowToken,
  from: bigint,
  to: bigint,
  ctl: { cancelled: boolean },
): Promise<FlowTransfer[]> {
  const all: FlowTransfer[] = []
  for (let s = from; s <= to; s += CHUNK) {
    const e = s + CHUNK - 1n > to ? to : s + CHUNK - 1n
    all.push(...(await fetchRange(client, token, s, e)))
    if (ctl.cancelled) break
  }
  return all
}

/** Merge into the kept list; returns the merged list and the transfers that were new. */
function merge(prev: FlowTransfer[], incoming: FlowTransfer[]) {
  const seen = new Set(prev.map((t) => t.id))
  const fresh = incoming.filter((t) => !seen.has(t.id))
  const merged = [...fresh, ...prev]
    .sort((a, b) => (a.block === b.block ? 0 : a.block > b.block ? -1 : 1))
    .slice(0, MAX_KEPT)
  return { merged, fresh }
}

export function useTokenFlow(token: FlowToken, onNew?: (fresh: FlowTransfer[]) => void): FlowApi {
  const client = usePublicClient({ chainId: ARC.id })
  const [initial] = useState(() => readCache(token.symbol))
  const [state, setState] = useState<FlowState>(() => ({
    transfers: initial?.transfers ?? [],
    head: null,
    startBlock: initial?.start ?? null,
    scannedTo: initial?.scanned ?? null,
    status: 'loading',
    error: null,
    loadingOlder: false,
    freshIds: new Set<string>(),
    realtime: false,
    firstLoadDone: initial !== null,
    scanning: false,
  }))
  const dataRef = useRef<Data>({ transfers: [], start: null, scanned: null })
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const onNewRef = useRef(onNew)
  const olderBusyRef = useRef(false)

  useEffect(() => {
    onNewRef.current = onNew
  })

  useEffect(() => {
    if (!client) return
    const ctl = { cancelled: false, synced: false }
    const data: Data = {
      transfers: initial?.transfers ?? [],
      start: initial?.start ?? null,
      scanned: initial?.scanned ?? null,
    }
    dataRef.current = data

    const publish = (head: bigint, fresh: FlowTransfer[] = []) => {
      setState((p) => ({
        ...p,
        head,
        transfers: data.transfers,
        startBlock: data.start,
        scannedTo: data.scanned,
        freshIds: new Set(fresh.map((t) => t.id)),
        status: 'live',
        error: null,
      }))
    }
    const fail = (e: unknown) => {
      // a failing HTTP call is not an outage while the WebSocket is still delivering
      if (rt.connected) return
      setState((p) => ({ ...p, status: 'error', error: e instanceof Error ? e.message : 'RPC error' }))
    }

    const rt = {
      ws: null as WebSocket | null,
      connected: false,
      failures: 0,
      retries: 0,
      buffer: [] as FlowTransfer[],
      flushTimer: undefined as ReturnType<typeof setTimeout> | undefined,
      reconnectTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    }

    // Push new transfers to the UI in small batches so a burst does not thrash rendering.
    const flush = () => {
      rt.flushTimer = undefined
      if (rt.buffer.length === 0 || ctl.cancelled) return
      const incoming = rt.buffer
      rt.buffer = []
      const { merged, fresh } = merge(data.transfers, incoming)
      if (fresh.length === 0) return
      data.transfers = merged
      const top = fresh.reduce((m, t) => (t.block > m ? t.block : m), 0n)
      setState((p) => ({
        ...p,
        transfers: merged,
        head: p.head !== null && p.head > top ? p.head : top,
        freshIds: new Set(fresh.map((t) => t.id)),
        status: 'live',
        error: null,
      }))
      if (ctl.synced) onNewRef.current?.(fresh)
    }

    const connect = () => {
      if (!WS_URL || ctl.cancelled) return
      const ws = new WebSocket(WS_URL)
      rt.ws = ws
      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_subscribe',
            params: ['logs', { address: token.address, topics: [TRANSFER_TOPIC] }],
          }),
        )
      }
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { id?: number; params?: { result?: RawLog & { removed?: boolean } } }
          if (msg.id === 1) {
            rt.connected = true
            rt.retries = 0
            setState((p) => ({ ...p, realtime: true }))
            return
          }
          const l = msg.params?.result
          if (!l || l.removed || !Array.isArray(l.topics) || l.topics.length < 3) return
          rt.buffer.push({
            id: `${l.transactionHash}-${BigInt(l.logIndex).toString()}`,
            hash: l.transactionHash,
            block: BigInt(l.blockNumber),
            ts: l.blockTimestamp ? Number(BigInt(l.blockTimestamp)) : Math.floor(Date.now() / 1000),
            from: topicToAddress(l.topics[1]),
            to: topicToAddress(l.topics[2]),
            value: BigInt(l.data === '0x' ? '0x0' : l.data),
          })
          rt.flushTimer ??= setTimeout(flush, FLUSH_MS)
        } catch {
          // ignore malformed frames
        }
      }
      ws.onclose = () => {
        rt.connected = false
        if (ctl.cancelled) return
        setState((p) => ({ ...p, realtime: false }))
        rt.retries += 1
        rt.reconnectTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** rt.retries))
      }
      ws.onerror = () => ws.close()
    }

    const poll = async () => {
      try {
        const head = await client.getBlockNumber()
        // show the block number as soon as it is known, before any transfers are read
        setState((p) => (p.head !== null && p.head >= head ? p : { ...p, head }))
        if (data.scanned === null) {
          const start = head > LOOKBACK_BLOCKS ? head - LOOKBACK_BLOCKS : 0n
          const quickFrom = head - start > QUICK_BLOCKS ? head - QUICK_BLOCKS : start
          setState((p) => ({ ...p, scanning: true }))
          const first = await fetchRange(client, token, quickFrom, head)
          if (ctl.cancelled) return
          data.transfers = merge(data.transfers, first).merged
          data.start = quickFrom
          data.scanned = head
          ctl.synced = true
          publish(head)
          setState((p) => ({ ...p, firstLoadDone: true }))
          writeCache(token.symbol, data)
          // fill in the rest of the window, newest to oldest, showing each part as it arrives
          let to = quickFrom - 1n
          while (to >= start && !ctl.cancelled) {
            const from = to - BACKFILL_CHUNK + 1n > start ? to - BACKFILL_CHUNK + 1n : start
            try {
              const part = await fetchRange(client, token, from, to)
              if (ctl.cancelled) return
              data.transfers = merge(data.transfers, part).merged
              data.start = from
              setState((p) => ({ ...p, transfers: data.transfers, startBlock: from }))
            } catch {
              break
            }
            to = from - 1n
          }
          // an empty window is widened a few steps so the page can say when the last transfer happened
          for (let i = 0; i < WIDEN_STEPS && !ctl.cancelled && data.transfers.length === 0 && data.start !== null && data.start > 0n; i++) {
            try {
              const upTo: bigint = (data.start ?? 1n) - 1n
              const fromBlock: bigint = upTo > OLDER_STEP ? upTo - OLDER_STEP + 1n : 0n
              const older = await scan(client, token, fromBlock, upTo, ctl)
              if (ctl.cancelled) return
              data.transfers = merge(data.transfers, older).merged
              data.start = fromBlock
              setState((p) => ({ ...p, transfers: data.transfers, startBlock: fromBlock }))
            } catch {
              break
            }
          }
          setState((p) => ({ ...p, scanning: false }))
          writeCache(token.symbol, data)
        } else if (head > data.scanned) {
          const gap = head - data.scanned
          let from = data.scanned + 1n
          if (gap > MAX_GAP) {
            // cached data is too old to stitch: rescan the recent window only
            from = head - LOOKBACK_BLOCKS
            data.transfers = []
            data.start = from
          }
          const to = head - from > 2000n ? from + 2000n : head
          const incoming = await scan(client, token, from, to, ctl)
          if (ctl.cancelled) return
          const { merged, fresh } = merge(data.transfers, incoming)
                    data.transfers = merged
          data.scanned = to
          publish(head, ctl.synced ? fresh : [])
          setState((p) => (p.firstLoadDone ? p : { ...p, firstLoadDone: true }))
          writeCache(token.symbol, data)
          if (fresh.length > 0 && ctl.synced) onNewRef.current?.(fresh)
          ctl.synced = true
        } else {
          ctl.synced = true
          setState((p) => ({ ...p, head, status: 'live', error: null, firstLoadDone: true }))
        }
        rt.failures = 0
      } catch (e) {
        rt.failures += 1
        if (!ctl.cancelled) fail(e)
      }
      if (!ctl.cancelled) {
        const delay =
          rt.failures > 0 ? Math.min(MAX_BACKOFF_MS, POLL_MS * 2 ** rt.failures) : rt.connected ? POLL_WS_MS : POLL_MS
        timerRef.current = setTimeout(() => void poll(), delay)
      }
    }

    connect()
    void poll()
    return () => {
      ctl.cancelled = true
      if (timerRef.current) clearTimeout(timerRef.current)
      if (rt.flushTimer) clearTimeout(rt.flushTimer)
      if (rt.reconnectTimer) clearTimeout(rt.reconnectTimer)
      rt.ws?.close()
    }
  }, [client, token, initial])

  const loadOlder = useCallback(async () => {
    const data = dataRef.current
    if (!client || olderBusyRef.current || data.start === null || data.start <= 0n) return
    olderBusyRef.current = true
    setState((p) => ({ ...p, loadingOlder: true }))
    try {
      const to = data.start - 1n
      const from = to > OLDER_STEP ? to - OLDER_STEP + 1n : 0n
      const older = await scan(client, token, from, to, { cancelled: false })
      const { merged } = merge(data.transfers, older)
      data.transfers = merged
      data.start = from
      setState((p) => ({ ...p, transfers: merged, startBlock: from, loadingOlder: false }))
      writeCache(token.symbol, data)
    } catch (e) {
      setState((p) => ({
        ...p,
        loadingOlder: false,
        status: 'error',
        error: e instanceof Error ? e.message : 'RPC error',
      }))
    } finally {
      olderBusyRef.current = false
    }
  }, [client, token])

  const canLoadOlder =
    state.head !== null &&
    state.startBlock !== null &&
    state.startBlock > 0n &&
    state.head - state.startBlock < MAX_WINDOW &&
    !state.loadingOlder

  return { ...state, loadOlder, canLoadOlder }
}
