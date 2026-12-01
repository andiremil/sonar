import { createContext, useContext } from 'react'
import { DEFAULT_TOKEN, currencySign, type FlowToken } from '@/lib/tokens'

export const TokenContext = createContext<FlowToken>(DEFAULT_TOKEN)

export const useToken = () => useContext(TokenContext)

/** Currency sign for the active token ($ for USDC, € for EURC). */
export const useSign = () => currencySign(useContext(TokenContext).symbol)
