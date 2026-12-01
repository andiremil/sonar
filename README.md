# Sonar

Sonar is a live stablecoin flow tracker for Arc mainnet. It shows USDC and EURC transfers as they happen, ranks the wallets behind them, and adds a Swaps tab with volume and token analytics from Uniswap v4. It only reads the chain and never sends transactions.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Real time transfer feed for USDC and EURC, with filters for minimum size, address and direction
- Network stats with a volume chart
- Swaps tab with volume and token analytics
- Wallet search with a detail panel showing balances, flows and top counterparties
- Wallet leaderboard
- Follow wallets

## Tech stack

- React 18, TypeScript and Vite
- Tailwind CSS 3
- wagmi 2, viem and ConnectKit (injected browser wallets only), with TanStack Query
- framer-motion, lucide-react and Sonner for the interface
- Bun for the optional data server (`server/`) and for package management
- Docker (optional) to run the app and the data server in one container

The repository also keeps the Arc Studio template tooling for contracts and deployment (`contracts/`, `scripts/`, the Foundry config). Sonar does not use it and deploys no contracts.

## How it works

Sonar reads Arc mainnet (chain ID 5042) and displays what it finds in real time. It does not write to the chain.

**Transfers.** The browser connects to the public Arc mainnet RPC (`https://rpc.mainnet.arc.io`) through viem. It loads the most recent ERC-20 `Transfer` events of the USDC and EURC contracts, then subscribes over the RPC's WebSocket (`wss://rpc.mainnet.arc.io`) so new transfers appear as blocks arrive. Stats, the volume chart, the leaderboard, and the wallet panel (flows and top counterparties) are calculated in the browser from those events. Balances are read from the token contracts. Transfers that belong to one transaction are grouped into a single expandable entry. Native USDC sends that do not go through the ERC-20 contract are not included. The first blocks and the block number appear within a second or two, and the rest of the recent window fills in behind them. If a token has no transfers in the window, the feed says so and offers to look further back. New transfers arrive over the WebSocket, and a background check every 15 seconds (every 4 seconds if the WebSocket drops) fills any gap.

**Swaps.** The Swaps tab reads the Uniswap v4 `Swap` and `Initialize` events on Arc mainnet and values pools paired with USDC. Token names come from the token contracts, so Sonar flags contracts that copy the name of an official Arc token and tokens whose volume comes from very few wallets. Prices are taken from swaps of at least 1 USDC, and a token with no believable price (too little liquidity, or an absurd quote) shows a dash and is hidden from the table by default, together with likely fakes. A toggle above the table shows them. Wallets are the senders of the swap transactions, so bots and relayers can appear, and profit and loss figures are estimates. The page refreshes the swap data every 3 to 5 seconds.

**Where the swap data comes from.**
- With the optional data server running (`bun run server`), the server indexes about six hours of swaps and transfers and serves them under `/api`. The 1h, 3h and 6h ranges for transfers need it.
- Without it, for example on a static host, the browser reads swaps directly from the RPC and keeps about the last hour. Known pools come from `public/swap-pools.json`, a starter list built by `scripts/build-swap-seed.ts`.

**Saved in your browser.** Followed wallets, wallet labels, alert settings, the theme and a short cache of recent transfers are stored in `localStorage`. Nothing is sent to a server of ours.

## Setup and run

Prerequisite: [Bun](https://bun.sh) 1.3.14 (see `.bun-version`).

```bash
bun install
bun run dev      # app at http://localhost:5173
```

Optional, in a second terminal, the data server for longer history and a faster Swaps tab:

```bash
bun run server   # listens on http://127.0.0.1:3001, proxied by the dev server at /api
```

Build and run everything from one process (the server also serves the built app):

```bash
bun run build
bun run start
```

Other commands:

```bash
bun run check    # lint and typecheck
docker build -t sonar . && docker run -p 7860:7860 sonar   # app and data server in one container
bun run scripts/build-swap-seed.ts   # refresh public/swap-pools.json after the server has been running for a while
```

## Environment variables

The web app reads no environment variables. The optional data server reads a few, all with defaults. They are listed, with a comment for each, in [`env.example`](env.example). Copy it to `.env` and uncomment only what you need. Real `.env` files are git-ignored and must never be committed.

## Disclaimer

Sonar is read only: it reads public data from Arc mainnet and never signs or sends a transaction. The data comes from public RPC endpoints, can be delayed or incomplete, and may contain tokens that imitate real ones. Nothing here is financial advice.
