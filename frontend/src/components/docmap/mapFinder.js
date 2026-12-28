// ============================================================================
//  mapFinder.js — Üstteki aramanın haritayla bağı. Ekrandaki harita kendini buraya yazar; arama
//  penceresi "Haritada göster" satırlarını buradan alır. Yazdıkça eşleşmeyen kartlar soluklaşır,
//  satır seçilince kart ortalanır ve parlar. Haritanın ayrı arama düğmesi yoktur.
// ============================================================================
import { useEffect, useRef } from 'react'

let current = null

/** `finder`: { root(), find(q) -> [{ id, code, title }], preview(q), go(id) } */
export function useMapFinder(finder) {
  const latest = useRef(finder)
  latest.current = finder
  useEffect(() => {
    const own = latest
    current = own
    return () => {
      if (current === own) current = null
    }
  }, [])
}

/** Ekrandaki harita; başka bir pencerenin arkasında kalmışsa yoktur. */
export function mapFinder() {
  const root = current?.current.root()
  return root?.isConnected && !root.closest('[inert], [aria-hidden="true"], [hidden]')
    ? current.current
    : null
}
