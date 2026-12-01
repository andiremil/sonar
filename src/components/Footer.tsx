import { ARC } from '@/lib/chain'

const RPC_HOST = new URL(ARC.rpcUrls.default.http[0]).host

/** Says where the numbers come from and how often they refresh. */
export function Footer({ variant }: { variant: 'flow' | 'swaps' }) {
  return (
    <footer className="shrink-0 pb-1 text-center text-[11px] leading-relaxed text-[var(--subtle)]">
      <p>
        {variant === 'flow' ? (
          <>
            <span className="font-medium text-[var(--muted)]">Data source:</span> the Arc mainnet RPC ({RPC_HOST}). New USDC and EURC
            transfers arrive over a WebSocket subscription as blocks are produced, and a check every 15 seconds (every 4 seconds if the
            WebSocket drops) fills any gap. The 1h to 6h ranges, when shown, come from Sonar's own data server reading the same RPC.
          </>
        ) : (
          <>
            <span className="font-medium text-[var(--muted)]">Data source:</span> Uniswap v4 swap events on Arc mainnet, read from the
            same RPC ({RPC_HOST}) in your browser or through Sonar's data server. This page refreshes every 3 to 5 seconds. Prices are
            taken from the swaps themselves, not from an oracle.
          </>
        )}
      </p>
      <p>Sonar only reads the chain and never sends transactions. Not financial advice.</p>
    </footer>
  )
}
