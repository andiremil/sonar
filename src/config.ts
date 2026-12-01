/**
 * wagmi configuration
 * Built with Arc Studio — https://studio.arc.io
 */

import { http, createConfig } from 'wagmi'
import { mainnet } from 'wagmi/chains'
import { ARC } from '@/lib/chain'
import { injected } from 'wagmi/connectors'
import { registerChain } from './tracing'

// Pre-register chain RPC URLs so trace events show correct chain names immediately
registerChain(ARC.id, ARC.rpcUrls.default.http[0])

export const config = createConfig({
  chains: [ARC, mainnet], // Ethereum mainnet is needed for ENS resolution
  connectors: [injected()],
  transports: {
    [ARC.id]: http(),
    [mainnet.id]: http(), // ENS resolution uses mainnet
  },
})
