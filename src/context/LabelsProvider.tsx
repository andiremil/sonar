import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { LabelsContext } from '@/context/labels-context'

const KEY = 'arcpulse:labels:v1'

function load(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string'))
  } catch {
    return {}
  }
}

export function LabelsProvider({ children }: { children: ReactNode }) {
  const [labels, setLabels] = useState<Record<string, string>>(load)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(labels))
  }, [labels])

  const getLabel = useCallback((a: string) => labels[a.toLowerCase()], [labels])
  const setLabel = useCallback((a: string, name: string) => {
    const key = a.toLowerCase()
    const clean = name.trim().slice(0, 24)
    setLabels((prev) => {
      const next = { ...prev }
      if (clean) next[key] = clean
      else delete next[key]
      return next
    })
  }, [])

  const value = useMemo(() => ({ getLabel, setLabel }), [getLabel, setLabel])
  return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>
}
