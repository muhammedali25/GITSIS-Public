// ============================================================================
//  dataEvents.js — "Sunucuda bir şey yazıldı" bildirimi (apiClient yayar). Yoklamayla okunan sayaçlar
//  (İşlerim, zil) kendi eylemimizden sonra bir sonraki yoklamayı beklemeden tazelenir. Başka
//  kullanıcıların işlemleri yine yoklamayla gelir.
// ============================================================================
import { useEffect, useRef } from 'react'

export const DATA_WRITTEN_EVENT = 'gitsis:data-written'

/** Sayaçları ilgilendirmeyen yazmalar: düzenleme kilidi (kalp atışı), oturum, "gördüm" işareti. */
const IGNORED_WRITES = /\/lock(?:\?|$)|\/auth\/|mark-visited/

/** Başarılı bir yazma isteğinin ardından (apiClient). */
export function emitDataWritten(url) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(DATA_WRITTEN_EVENT, { detail: { url: String(url || '') } }))
}

/**
 * Yazma bildiriminde `fn` çağrılır; art arda bildirimler `delay` içinde tek çağrıda birleşir.
 * `only` verilirse yalnız eşleşen yollar, `ignore` ile eşleşenler hiç sayılmaz.
 */
export function useDataWritten(fn, { delay = 300, only = null, ignore = IGNORED_WRITES } = {}) {
  const latest = useRef({ fn, only, ignore })
  latest.current = { fn, only, ignore }
  useEffect(() => {
    let timer = null
    const run = () => {
      // Tazeleme "en iyi çaba"dır: hata bir sonraki yoklamada düzelir.
      Promise.resolve()
        .then(() => latest.current.fn?.())
        .catch(() => {})
    }
    const on = (e) => {
      const url = e.detail?.url || ''
      const { only: match, ignore: skip } = latest.current
      if (skip?.test(url) || (match && !match.test(url))) return
      clearTimeout(timer)
      timer = setTimeout(run, delay)
    }
    window.addEventListener(DATA_WRITTEN_EVENT, on)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(DATA_WRITTEN_EVENT, on)
    }
  }, [delay])
}
