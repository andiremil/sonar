export interface FlowTransfer {
  id: string
  hash: `0x${string}`
  block: bigint
  ts: number
  from: `0x${string}`
  to: `0x${string}`
  value: bigint
}

export interface WalletStat {
  address: `0x${string}`
  received: bigint
  sent: bigint
  net: bigint
  volume: bigint
  txCount: number
  lastTs: number
}

const ZERO = '0x0000000000000000000000000000000000000000'

export function aggregateWallets(transfers: FlowTransfer[]): WalletStat[] {
  const map = new Map<string, WalletStat>()
  const touch = (address: `0x${string}`): WalletStat => {
    const key = address.toLowerCase()
    let s = map.get(key)
    if (!s) {
      s = { address, received: 0n, sent: 0n, net: 0n, volume: 0n, txCount: 0, lastTs: 0 }
      map.set(key, s)
    }
    return s
  }
  for (const t of transfers) {
    if (t.from.toLowerCase() !== ZERO) {
      const s = touch(t.from)
      s.sent += t.value
      s.txCount += 1
      s.lastTs = Math.max(s.lastTs, t.ts)
    }
    if (t.to.toLowerCase() !== ZERO) {
      const s = touch(t.to)
      s.received += t.value
      s.txCount += 1
      s.lastTs = Math.max(s.lastTs, t.ts)
    }
  }
  const out = [...map.values()]
  for (const s of out) {
    s.net = s.received - s.sent
    s.volume = s.received + s.sent
  }
  return out
}

export function walletTransfers(transfers: FlowTransfer[], address: string): FlowTransfer[] {
  const a = address.toLowerCase()
  return transfers.filter((t) => t.from.toLowerCase() === a || t.to.toLowerCase() === a)
}
