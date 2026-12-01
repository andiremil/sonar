import { defineChain } from 'viem'
import { requireChain } from '@/onchain-facts'

const MAINNET_ID = 5042
const facts = requireChain(MAINNET_ID)

/** Arc mainnet, built from the app's onchain facts. Sonar only reads from it. */
export const ARC = defineChain({
  id: MAINNET_ID,
  name: facts.name,
  nativeCurrency: { name: 'USDC', symbol: facts.nativeCurrency.symbol, decimals: facts.nativeCurrency.decimals },
  rpcUrls: {
    default: {
      http: facts.rpcUrls,
      webSocket: [facts.rpcUrls[0].replace(/^https:/, 'wss:')],
    },
  },
  blockExplorers: { default: { name: 'Arc Explorer', url: facts.explorerBase } },
})
