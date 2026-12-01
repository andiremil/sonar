# Sonar

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

Sonar is a live stablecoin flow tracker for Arc mainnet: a real time USDC and EURC transfer feed, network stats, a wallet leaderboard and wallet panel, and a Swaps tab with Uniswap v4 volume and token analytics. It only reads the chain and never sends transactions.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask, etc.)
- Chain: Arc mainnet (Chain ID: 5042, defined in `src/lib/chain.ts` from the onchain facts). Sonar is read only.
- Token: USDC (6 decimals), address from `getUsdc(5042)`; EURC is the official Arc token listed in `src/lib/swapsCore.ts`
- Toasts: Sonner

## Key Files

- `src/App.tsx` - Main application logic
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Sonar

- Sonar tracks live USDC and EURC transfers on Arc mainnet: feed, wallet leaderboard, follow list, alerts, wallet panel (read only).
- Live data comes from the chain over RPC in the browser. `server/indexer.ts` (`bun run server`) is optional: it adds the 1h, 3h and 6h ranges and is proxied at `/api` by Vite. Static hosts have no indexer, so the app hides those ranges.
- `server/swaps.ts` powers the Swaps view: read-only Uniswap v4 swap indexing on Arc mainnet (chain 5042). It only reads logs and view calls, signs nothing, and values pools paired with USDC. Volume is the USDC side of each swap. The Swap event amounts are from the swapper's side: a negative USDC amount means the swapper paid USDC, which is a buy.
- The Uniswap v4 PoolManager address comes from the Uniswap-on-Arc deployment reference and its code is checked at startup. Do not replace it with an address from any other source.
- No contracts are deployed. The EURC address is the official Arc token listed in `OFFICIAL_TOKENS` in `src/lib/swapsCore.ts`. The web app reads no environment variables; the optional data server's variables are listed in `env.example`.
- Browser-saved data uses `arcpulse:*` localStorage keys. Keep those keys so existing users keep their labels and follow list.

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run dev
```
