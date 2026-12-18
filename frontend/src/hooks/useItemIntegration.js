// ============================================================================
//  useItemIntegration.js — Bir öğenin dış bağları ve işleri (GET /integrations/items/:type/:id).
//  İşlemler 202 döner ("kuyruğa alındı"); sonuç gelene kadar `useVisiblePolling` ile seyrek yoklanır:
//  yalnız kuyrukta bir bağ / iş varken, sekme görünürken ve en çok MAX_POLLS kez — sonsuz yoklama yoktur.
//  "Yenile" (durum çekme) işi öğeye bağlı iş listesinde GÖRÜNMEZ (sunucuda öğe kimliği taşımaz); bu yüzden
//  `watchRefresh(linkIds)` bağların `lastSyncedAt` değerini not alır ve değişene kadar (aynı sınırlarla) yoklar.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { getItemIntegration } from '../services/integrationService.js'
import { useVisiblePolling } from './useVisiblePolling.js'
import { isLiveJob, isPendingLink } from '../utils/integrationUtils.js'
import { notifyExternalLinksChanged } from './useExternalStatuses.js'

export const POLL_MS = 5000
export const MAX_POLLS = 36 // ≈ 3 dakika; arka plan döngüsü 60 sn'de bir çalışır

export default function useItemIntegration(
  projectId,
  entityType,
  entityId,
  { enabled = true } = {},
) {
  const [state, setState] = useState({ loading: true, links: [], jobs: [], error: null })
  const polls = useRef(0)
  const alive = useRef(true)
  const lastSig = useRef(null) // bağ kümesi imzası: değişince açık tablolara haber verilir
  const watchRef = useRef(null) // { base: Map<linkId, lastSyncedAt> } — yenileme sonucu beklenen bağlar
  const [watching, setWatching] = useState(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const reload = useCallback(async () => {
    if (!projectId || !entityId) return null
    try {
      const r = await getItemIntegration(projectId, entityType, entityId)
      if (alive.current) {
        setState({ loading: false, links: r?.links || [], jobs: r?.jobs || [], error: null })
        const sig = (r?.links || [])
          .map((l) => `${l.id}:${l.state}:${l.externalStatus || ''}`)
          .join('|')
        if (lastSig.current !== null && lastSig.current !== sig) notifyExternalLinksChanged()
        lastSig.current = sig
        const w = watchRef.current
        if (w) {
          const byId = new Map((r?.links || []).map((l) => [l.id, l.lastSyncedAt || null]))
          const pendingIds = [...w.base.keys()].filter(
            (id) => byId.has(id) && byId.get(id) === w.base.get(id),
          )
          if (!pendingIds.length) {
            watchRef.current = null
            setWatching(false)
          }
        }
      }
      return r
    } catch (error) {
      if (alive.current) setState((s) => ({ ...s, loading: false, error }))
      return null
    }
  }, [projectId, entityType, entityId])

  useEffect(() => {
    polls.current = 0
    watchRef.current = null
    lastSig.current = null
    setWatching(false)
    setState({ loading: true, links: [], jobs: [], error: null })
    if (enabled) reload()
  }, [enabled, reload])

  const waiting = state.links.some(isPendingLink) || state.jobs.some(isLiveJob) || watching
  useVisiblePolling(
    async () => {
      polls.current += 1
      await reload()
    },
    POLL_MS,
    { enabled: enabled && waiting && polls.current < MAX_POLLS },
  )
  const exhausted = waiting && polls.current >= MAX_POLLS
  /** İşlem sonrası: yoklama sayacını sıfırla ve hemen tazele. */
  const refreshNow = useCallback(() => {
    polls.current = 0
    return reload()
  }, [reload])
  /** Durum çekme isteği yollandıktan sonra çağrılır: bu bağların eşitleme zamanı değişene kadar yoklanır. */
  const watchRefresh = useCallback(
    (linkIds) => {
      const base = new Map()
      for (const l of state.links)
        if ((linkIds || []).includes(l.id)) base.set(l.id, l.lastSyncedAt || null)
      watchRef.current = base.size ? { base } : null
      setWatching(base.size > 0)
      polls.current = 0
    },
    [state.links],
  )
  return { ...state, waiting, exhausted, reload: refreshNow, watchRefresh }
}
