// Şartname görünümü blokları için kararlı eylem bağlamı (blok bileşenleri memo'lu kalır).
import { createContext, useContext } from 'react'

export const SpecContext = createContext(null)
export const useSpec = () => useContext(SpecContext)
