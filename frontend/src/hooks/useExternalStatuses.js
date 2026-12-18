// ============================================================================
//  useExternalStatuses.js — Tablolardaki isteğe bağlı "Dış durum" sütunu için TOPLU okuma
//  (GET /integrations/links?entityType=&entityIds=…; önbellekten, dış çağrı yok, satır başına istek yok).
//  Projede bağlama yoksa ya da sütun görünür değilse hiç istek atılmaz. Satır kümesi değişince (kimlik
//  imzası) bir kez daha okunur; en çok MAX_IDS satır sorulur.
//    const { statusOf, enabled } = useExternalStatuses(projectId, 'requirement', rows, { visible })
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { listLinks } from '../services/integrationService.js'
import useIntegrationBindings from './useIntegrationBindings.js'
import { pickExternalCell } from '../utils/integrationUtils.js'

export const MAX_IDS = 3000

// Öğe panelinde bir bağ eklenir / kaldırılır / durumu değişirse açık tablolar yeniden okur (tek çağrı).
const subs = new Set()
export const notifyExternalLinksChanged = () => {
  for (const fn of subs) fn()
}

export default function useExternalStatuses(projectId, entityType, rows, { visible = true } = {}) {
  const { enabled: hasBinding } = useIntegrationBindings(projectId, { enabled: visible })
  const on = Boolean(visible && hasBinding)
  const ids = useMemo(() => (rows || []).slice(0, MAX_IDS).map((r) => r.id), [rows])
  const sig = useMemo(() => ids.join(','), [ids])
  const [byId, setById] = useState(() => new Map())
  const idsRef = useRef(ids)
  idsRef.current = ids
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const fn = () => setTick((n) => n + 1)
    subs.add(fn)
    return () => subs.delete(fn)
  }, [])
  useEffect(() => {
    if (!on || !projectId || !idsRef.current.length) return undefined
    let alive = true
    listLinks(projectId, entityType, idsRef.current)
      .then((links) => {
        if (!alive) return
        const m = new Map()
        for (const l of links) m.set(l.entityId, [...(m.get(l.entityId) || []), l])
        setById(m)
      })
      .catch(() => alive && setById(new Map()))
    return () => {
      alive = false
    }
  }, [on, projectId, entityType, sig, tick])
  const statusOf = useMemo(() => (row) => (row ? pickExternalCell(byId.get(row.id)) : null), [byId])
  return { statusOf, byId, enabled: on }
}
