import { createContext } from 'react'

export const StellarPalette = createContext<string[] | undefined>(undefined)
export const SetStellarPalette = createContext<(palette?: string[]) => void>(() => {})
