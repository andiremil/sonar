import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { ARC } from '@/lib/chain'

// address (lowercase) -> has contract code. Shared across components for the session.
const cache = new Map<string, boolean>()

/** Looks up which of the given addresses are contracts. Returns undefined while unknown. */
export function useIsContract(addresses: string[]): (address: string) => boolean | undefined {
  const client = usePublicClient({ chainId: ARC.id })
  const [, setVersion] = useState(0)
  const key = addresses.map((a) => a.toLowerCase()).join(',')

  useEffect(() => {
    if (!client || !key) return
    const missing = key.split(',').filter((a) => !cache.has(a))
    if (missing.length === 0) return
    const ctl = { active: true }
    void Promise.all(
      missing.map(async (a) => {
        try {
          const code = await client.getCode({ address: a as `0x${string}` })
          cache.set(a, code !== undefined && code !== '0x')
        } catch {
          // leave unknown; it will be retried when the list changes
        }
      }),
    ).then(() => {
      if (ctl.active) setVersion((v) => v + 1)
    })
    return () => {
      ctl.active = false
    }
  }, [client, key])

  return (address: string) => cache.get(address.toLowerCase())
}
