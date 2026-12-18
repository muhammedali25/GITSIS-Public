// ============================================================================
//  useQuerySchema — `GET …/query/schema?entity=` (sözleşme 19 §3.3), sayfa açılışında entity başına BİR kez.
//  Modül önbelleği: aynı proje + tablo için ikinci istek atılmaz (sorgu satırı yeniden bağlansa da).
//  Şema yüklenemezse sorgu satırı yine çalışır (renklendirme / çalıştırma sunucuya gider); yalnız tamamlama kapalı kalır.
// ============================================================================
import { useEffect, useState } from 'react'
import { getQuerySchema } from '../services/queryService.js'

const CACHE = new Map() // `${pid}:${entity}` -> { schema } | { promise }

/** Testler için. */
export function clearQuerySchemaCache() {
  CACHE.clear()
}

/** Şemayı (önbellekten ya da sunucudan) verir; hata yinelenmesin diye başarısız istek önbelleğe alınmaz. */
export function loadQuerySchema(projectId, entity) {
  const key = `${projectId}:${entity}`
  const hit = CACHE.get(key)
  if (hit?.schema) return Promise.resolve(hit.schema)
  if (hit?.promise) return hit.promise
  const promise = getQuerySchema(projectId, entity)
    .then((schema) => {
      CACHE.set(key, { schema })
      return schema
    })
    .catch((err) => {
      CACHE.delete(key)
      throw err
    })
  CACHE.set(key, { promise })
  return promise
}

export default function useQuerySchema(projectId, entity, { enabled = true } = {}) {
  const key = `${projectId}:${entity}`
  const [state, setState] = useState(() => ({
    key,
    schema: CACHE.get(key)?.schema || null,
    error: null,
  }))
  useEffect(() => {
    if (!enabled || !projectId || !entity) return undefined
    let alive = true
    const cached = CACHE.get(key)?.schema
    if (cached) {
      setState({ key, schema: cached, error: null })
      return undefined
    }
    loadQuerySchema(projectId, entity)
      .then((schema) => alive && setState({ key, schema, error: null }))
      .catch((error) => alive && setState({ key, schema: null, error }))
    return () => {
      alive = false
    }
  }, [enabled, projectId, entity, key])
  const cur = state.key === key ? state : { schema: CACHE.get(key)?.schema || null, error: null }
  return { schema: cur.schema, error: cur.error, loading: enabled && !cur.schema && !cur.error }
}
