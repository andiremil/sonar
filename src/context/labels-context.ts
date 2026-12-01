import { createContext, useContext } from 'react'

export interface LabelsApi {
  getLabel: (address: string) => string | undefined
  setLabel: (address: string, name: string) => void
}

export const LabelsContext = createContext<LabelsApi>({
  getLabel: () => undefined,
  setLabel: () => {},
})

export const useLabels = () => useContext(LabelsContext)
