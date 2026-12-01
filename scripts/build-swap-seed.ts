/*
 * Builds the starter list of known USDC pools from the data server's snapshot.
 * Run it after the server has been indexing for a while, then redeploy:
 *   bun run scripts/build-swap-seed.ts
 * Output: server/seed/pools.json (used by a fresh server) and public/swap-pools.json (used by the browser reader).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { OFFICIAL_TOKENS } from '../src/lib/swapsCore'

const snap = JSON.parse(readFileSync('server/data/swaps.json', 'utf8')) as {
  st: { swapsNewest: number }
  pools: [string, string, boolean, number, number?][]
  metas: [string, string, number][]
  swaps: unknown[][]
}
const active = new Set<string>(snap.swaps.map((s) => s[4] as string))
type Seed = { pools: [string, string, boolean, number, number?][]; metas: [string, string, number][] }
// keep what the previous list already knew, so pools that are quiet right now are not forgotten
const previous: Seed = existsSync('public/swap-pools.json') ? (JSON.parse(readFileSync('public/swap-pools.json', 'utf8')) as Seed) : { pools: [], metas: [] }
const byId = new Map<string, Seed['pools'][number]>(previous.pools.map((p) => [p[0], p]))
for (const p of snap.pools) if (active.has(p[0]) || OFFICIAL_TOKENS.has(p[1])) byId.set(p[0], p)
const pools = [...byId.values()]
const tokens = new Set(pools.map((p) => p[1]))
const metaByToken = new Map<string, [string, string, number]>(previous.metas.map((m) => [m[0], m]))
for (const m of snap.metas) metaByToken.set(m[0], m)
const metas = [...metaByToken.values()].filter((m) => tokens.has(m[0]))
const body = JSON.stringify({ builtAt: new Date().toISOString(), scannedTo: snap.st.swapsNewest, pools, metas })
writeFileSync('server/seed/pools.json', body)
writeFileSync('public/swap-pools.json', body)
console.log({ pools: pools.length, metas: metas.length, scannedTo: snap.st.swapsNewest })
