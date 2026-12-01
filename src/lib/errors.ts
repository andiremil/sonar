export function parseOnchainError(error: unknown): string | null {
  const e = error as { message?: string; code?: number } | null
  const message = e?.message?.toLowerCase() ?? ''
  if (message.includes('user rejected') || e?.code === 4001) return null
  if (message.includes('insufficient funds') || message.includes('exceeds balance')) {
    return 'Insufficient balance. Add test USDC and try again.'
  }
  if (message.includes('reverted')) return 'Transaction failed. Please try again.'
  if (message.includes('network') || message.includes('timeout')) return 'Network issue. Check your connection and retry.'
  return 'Something went wrong. Please try again.'
}
