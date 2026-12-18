// ============================================================================
//  glossaryOccurrences.js — Sözlük vurgusu için (14 §8) terim konumları: öğe başına tek çağrı ya da
//  belge başına tek çağrı; sonuçlar bellekte tutulur. Okuma çizimi (RichContent) bağlam
//  (GlossaryOccurrencesContext, belge ölçeği) yoksa öğe çağrısına düşer.
// ============================================================================
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { getGlossaryOccurrences } from '../../services/qualityService.js'
import { useRichProject } from '../../context/RichTextContext.js'

export const GlossaryOccurrencesContext = createContext(null)

const cache = new Map() // anahtar -> Promise<{ items, terms }>

export function loadOccurrences(pid, key, params, fetcher = getGlossaryOccurrences) {
  const k = `${pid}|${key}`
  if (!cache.has(k)) {
    cache.set(
      k,
      Promise.resolve()
        .then(() => fetcher(pid, params))
        .catch(() => {
          cache.delete(k)
          return null
        }),
    )
  }
  return cache.get(k)
}

export function clearOccurrenceCache() {
  cache.clear()
}

/** { items: Map(`type:id` -> occurrences[]), terms: Map(id -> term) }. */
export function indexOccurrences(res) {
  const items = new Map()
  for (const it of res?.items || []) items.set(`${it.entityType}:${it.entityId}`, it)
  const terms = new Map((res?.terms || []).map((t) => [t.id, t]))
  return { items, terms }
}

/** Belge ölçeği sağlayıcı: belgenin tüm öğeleri için tek çağrı. `version` değişince yeniden çeker. */
export function GlossaryOccurrencesProvider({ documentId, version = 0, children }) {
  const pid = useRichProject()
  const [index, setIndex] = useState(null)
  useEffect(() => {
    let alive = true
    setIndex(null)
    if (!pid || !documentId) return undefined
    const key = `doc:${documentId}:${version}`
    loadOccurrences(pid, key, { documentId }).then(
      (res) => alive && res && setIndex(indexOccurrences(res)),
    )
    return () => {
      alive = false
    }
  }, [pid, documentId, version])
  return (
    <GlossaryOccurrencesContext.Provider value={index}>
      {children}
    </GlossaryOccurrencesContext.Provider>
  )
}

/** Bir öğenin terim konumları: { occurrences, terms } ya da null. */
export function useEntityOccurrences(entity, enabled = true) {
  const pid = useRichProject()
  const ctx = useContext(GlossaryOccurrencesContext)
  const [own, setOwn] = useState(null)
  const type = entity?.type
  const id = entity?.id
  const version = entity?.version ?? 0
  const fromCtx = ctx && type && id ? ctx.items.get(`${type}:${id}`) : null
  useEffect(() => {
    let alive = true
    setOwn(null)
    // Belge ölçeği bağlam yoksa yalnız `entity.own` istenen yerde (ayrıntı penceresi) öğe çağrısı yapılır (N+1 yok).
    if (!enabled || ctx || !entity?.own || !pid || !type || !id) return undefined
    loadOccurrences(pid, `${type}:${id}:${version}`, { entityType: type, id }).then((res) => {
      if (!alive || !res) return
      const idx = indexOccurrences(res)
      setOwn({ item: idx.items.get(`${type}:${id}`), terms: idx.terms })
    })
    return () => {
      alive = false
    }
  }, [enabled, ctx, entity?.own, pid, type, id, version])
  return useMemo(() => {
    if (!enabled) return null
    if (ctx) return fromCtx ? { occurrences: fromCtx.occurrences || [], terms: ctx.terms } : null
    return own?.item ? { occurrences: own.item.occurrences || [], terms: own.terms } : null
  }, [enabled, ctx, fromCtx, own])
}
