import { useCallback, useEffect, useState } from 'react'

const KEY = 'arcpulse:watchlist:v1'

function load(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export function useWatchlist() {
  const [list, setList] = useState<string[]>(load)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(list))
  }, [list])

  const has = useCallback((a: string) => list.some((x) => x.toLowerCase() === a.toLowerCase()), [list])

  const toggle = useCallback((a: string) => {
    setList((prev) =>
      prev.some((x) => x.toLowerCase() === a.toLowerCase())
        ? prev.filter((x) => x.toLowerCase() !== a.toLowerCase())
        : [a, ...prev],
    )
  }, [])

  return { list, has, toggle }
}
