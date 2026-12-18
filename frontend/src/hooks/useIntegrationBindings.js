// ============================================================================
//  useIntegrationBindings.js — Etkin projenin dış sistem bağlamaları (GET /integrations/bindings; her proje
//  üyesi okur). Öğe panelindeki "Dış bağlar" bölümü ve tablodaki "Dış durum" sütunu yalnız en az bir bağlama
//  varsa görünür; bağlama yokken HİÇBİR dış çağrı ve görünüm değişikliği olmaz. Sonuç projeye göre kısa süre
//  önbelleğe alınır (bağlama değişince `invalidateIntegrationBindings` çağrılır).
//    const { bindings, active, loaded, enabled, reload } = useIntegrationBindings(projectId, { enabled })
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { listBindings } from '../services/integrationService.js'

const TTL_MS = 60000
const cache = new Map() // pid -> { at, data }
const inflight = new Map()
const listeners = new Set()

export function invalidateIntegrationBindings(pid) {
  if (pid) cache.delete(pid)
  else cache.clear()
  for (const fn of listeners) fn()
}

function fetchBindings(pid) {
  const hit = cache.get(pid)
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.data)
  if (inflight.has(pid)) return inflight.get(pid)
  const p = Promise.resolve(listBindings(pid))
    .then((r) => {
      const data = Array.isArray(r?.data) ? r.data : []
      cache.set(pid, { at: Date.now(), data })
      return data
    })
    .catch(() => {
      // Yetki yok / ağ hatası: bağlama yok sayılır (bugünkü görünüm); kısa süre tekrar denenmez.
      cache.set(pid, { at: Date.now(), data: [] })
      return []
    })
    .finally(() => inflight.delete(pid))
  inflight.set(pid, p)
  return p
}

/** Yalnız testler için. */
export function resetIntegrationBindingsCache() {
  cache.clear()
  inflight.clear()
}

export default function useIntegrationBindings(projectId, { enabled = true } = {}) {
  const [state, setState] = useState(() => {
    const hit = projectId ? cache.get(projectId) : null
    return { pid: projectId, data: hit?.data || [], loaded: Boolean(hit) }
  })
  const load = useCallback(() => {
    if (!projectId || !enabled) return undefined
    let alive = true
    fetchBindings(projectId).then((data) => {
      if (alive) setState({ pid: projectId, data, loaded: true })
    })
    return () => {
      alive = false
    }
  }, [projectId, enabled])
  useEffect(() => load(), [load])
  useEffect(() => {
    const fn = () => load()
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [load])
  const own = state.pid === projectId
  const data = own ? state.data : []
  return {
    bindings: data,
    active: data.filter((b) => b.isActive && b.endpoint?.isActive !== false),
    loaded: own && state.loaded,
    enabled: data.length > 0,
    reload: () => {
      invalidateIntegrationBindings(projectId)
    },
  }
}
