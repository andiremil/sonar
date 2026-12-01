import { ARC } from '@/lib/chain'
import { OFFICIAL_TOKENS } from '@/lib/swapsCore'
import { getUsdc } from '@/onchain-facts'

export interface FlowToken {
  symbol: string
  address: `0x${string}`
}

const usdc = getUsdc(ARC.id)
// EURC is one of the official Arc tokens the app already recognises
const eurc = [...OFFICIAL_TOKENS.entries()].find(([, symbol]) => symbol === 'EURC')?.[0]

export const FLOW_TOKENS: FlowToken[] = [
  ...(usdc ? [{ symbol: 'USDC', address: usdc.address as `0x${string}` }] : []),
  ...(eurc ? [{ symbol: 'EURC', address: eurc as `0x${string}` }] : []),
]

export const DEFAULT_TOKEN: FlowToken = FLOW_TOKENS[0]

export function currencySign(symbol: string): string {
  return symbol === 'EURC' ? '€' : '$'
}
