// ============================================================================
//  useQueryValidate — yazarken `POST …/query/validate` (sözleşme 19 §14.1): ≈250 ms gecikmeli, YARIŞ KORUMALI.
//  Her istek bir sıra numarası taşır; yalnız EN SON istenenin yanıtı kabul edilir (eski yanıt yeni metni ezmez) ve
//  önceki istek iptal edilir. Sonuç hangi metne ait olduğunu (`text`) taşır: renklendirme metin değiştiyse
//  eski ağacı kullanmaz.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { validateQuery } from '../services/queryService.js'
import { normalizeQueryError } from '../utils/queryLang.js'

export const VALIDATE_DELAY_MS = 250

export default function useQueryValidate({
  projectId,
  entity,
  text,
  enabled = true,
  delay = VALIDATE_DELAY_MS,
}) {
  const [result, setResult] = useState(null) // { text, valid, tree, normalized, warnings, error }
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const ctl = useRef(null)
  useEffect(() => {
    const src = String(text ?? '')
    if (!enabled || !projectId || !entity || !src.trim()) {
      seq.current += 1
      ctl.current?.abort?.()
      setResult(null)
      setPending(false)
      return undefined
    }
    setPending(true)
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      ctl.current?.abort?.()
      const c = typeof AbortController !== 'undefined' ? new AbortController() : null
      ctl.current = c
      try {
        const r = await validateQuery(projectId, entity, src, c ? { signal: c.signal } : undefined)
        if (mine !== seq.current) return
        setResult({
          text: src,
          valid: Boolean(r?.valid),
          tree: r?.tree || null,
          normalized: r?.normalized || '',
          warnings: r?.warnings || [],
          error: r?.error ? normalizeQueryError(r.error) : null,
        })
      } catch (err) {
        if (mine !== seq.current || err?.code === 'ERR_CANCELED') return
        // Ağ / 5xx: doğrulama bilinmiyor; satır çalışmaya devam eder, sunucu çalıştırmada yine denetler.
        setResult({
          text: src,
          valid: null,
          tree: null,
          normalized: '',
          warnings: [],
          error: null,
          failed: true,
        })
      } finally {
        if (mine === seq.current) setPending(false)
      }
    }, delay)
    return () => clearTimeout(timer)
  }, [projectId, entity, text, enabled, delay])
  useEffect(
    () => () => {
      seq.current += 1
      ctl.current?.abort?.()
    },
    [],
  )
  return { result, pending }
}
