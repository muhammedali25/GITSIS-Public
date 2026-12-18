// ============================================================================
//  useEditability — tablodaki GÖRÜNEN satırlar için TEK toplu `POST …/editability` (sözleşme 19 §4.2, §14.2).
//  Satır başına istek YOKTUR: eksik / eskimiş satırların kimlikleri gecikmeli (≈300 ms) tek istekte (en çok 1000)
//  gönderilir; pencere kaydıkça yalnız yeni görünen satırlar için yeniden toplu istek atılır. Satırın sürümü değişirse
//  (başkası düzenledi, liste tazelendi) o satır yeniden sorulur; kendi hücre kaydımızdan sonra `keep` sürümü
//  ilerletir (yeniden sorulmaz). Yanıt yarış korumalıdır; hata sessizdir (iyimser: sunucu yazmada yine denetler).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getEditability } from '../services/queryService.js'

export const EDITABILITY_DELAY_MS = 300
export const EDITABILITY_TTL_MS = 60_000
const MAX_IDS = 1000

export default function useEditability({ projectId, entity, rows, enabled = true }) {
  const cache = useRef(new Map()) // id -> { item, version, at }
  const [, bump] = useState(0)
  const seq = useRef(0)
  const sig = useMemo(
    () => (enabled ? rows.map((r) => `${r.id}:${r.version ?? ''}`).join('|') : ''),
    [enabled, rows],
  )
  // Proje / tür değişince önbellek sıfırlanır.
  const scope = `${projectId}:${entity}`
  const scopeRef = useRef(scope)
  if (scopeRef.current !== scope) {
    scopeRef.current = scope
    cache.current = new Map()
  }

  useEffect(() => {
    if (!enabled || !projectId || !entity || !sig) return undefined
    const now = Date.now()
    const need = rows.filter((r) => {
      const e = cache.current.get(r.id)
      return !e || e.version !== (r.version ?? null) || now - e.at > EDITABILITY_TTL_MS
    })
    if (!need.length) return undefined
    const mine = ++seq.current
    const timer = setTimeout(async () => {
      const batch = need.slice(0, MAX_IDS)
      try {
        const res = await getEditability(
          projectId,
          entity,
          batch.map((r) => r.id),
        )
        if (mine !== seq.current) return
        const at = Date.now()
        const byId = new Map((res?.items || []).map((i) => [i.id, i]))
        for (const r of batch) {
          const item = byId.get(r.id)
          if (item)
            cache.current.set(r.id, {
              item: { ...item, contentFields: res.contentFields },
              version: r.version ?? null,
              at,
            })
        }
        bump((n) => n + 1)
      } catch {
        /* iyimser: bilinmeyen satır düzenlenebilir sayılır; sunucu yazmada denetler */
      }
    }, EDITABILITY_DELAY_MS)
    return () => clearTimeout(timer)
    // rows yerine imza: aynı satırlarla yeniden çizim istek üretmez
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, enabled, projectId, entity])

  const itemOf = useCallback((id) => cache.current.get(id)?.item || null, [])
  /** Kendi hücre kaydımızdan sonra: düzenlenebilirlik aynı varsayılır, yalnız sürüm ilerletilir. */
  const keep = useCallback((id, version) => {
    const e = cache.current.get(id)
    if (e) cache.current.set(id, { ...e, version: version ?? null, at: Date.now() })
  }, [])
  return { itemOf, keep, rev: cache.current.size }
}
