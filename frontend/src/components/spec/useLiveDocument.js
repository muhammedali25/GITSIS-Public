// ============================================================================
//  useLiveDocument — Başkalarının kayıtları açık belgeye sayfa yenilenmeden gelir.
//  Sekme görünürken 5 sn'de bir belgenin değişiklik özeti sorulur (içerik taşımaz);
//  özet ekrandakinden farklıysa belge SESSİZ okunur ve proje koleksiyonları tazelenir.
//  Açık düzenleyicideki metne dokunulmaz (düzenleyici kendi anlık görüntüsünü tutar).
//  Değişen / yeni bloklar kısa süre işaretlenir. Hata olursa sonraki turda yeniden denenir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useVisiblePolling } from '../../hooks/useVisiblePolling.js'
import { getDocumentRevision, REVISION_POLL_MS } from '../../services/specDocumentsService.js'

export const LIVE_MARK_MS = 10 * 1000
// Proje koleksiyonları pahalıdır: art arda gelen uzak kayıtlarda en fazla bu sıklıkta tazelenir.
export const APP_REFRESH_MIN_MS = 15 * 1000
const NONE = new Set()

/** Bloğun ekranda görünen halini belirleyen alanların özeti. */
export function nodeSignature(n) {
  const item = n.requirement || n.testCase || null
  return JSON.stringify([
    n.parentNodeId ?? null,
    n.sortKey,
    n.version,
    item?.version,
    item?.approvalStatus,
    item?.locked,
    item?.status,
    item?.verificationStatus,
  ])
}

/** `before` listesine göre yeni ya da değişmiş düğümlerin kimlikleri. */
export function changedNodeIds(before, after) {
  const old = new Map(before.map((n) => [n.id, nodeSignature(n)]))
  return after.filter((n) => old.get(n.id) !== nodeSignature(n)).map((n) => n.id)
}

export default function useLiveDocument({
  projectId,
  docId,
  revision,
  enabled,
  nodes,
  load,
  refreshApp,
  pollMs = REVISION_POLL_MS,
}) {
  const [mark, setMark] = useState({ docId: null, ids: NONE, count: 0 })
  const latest = useRef({})
  latest.current = { enabled, projectId, docId, revision, nodes, load, refreshApp }
  const busy = useRef(false)
  const timer = useRef(null)
  const refresh = useRef({ at: 0, timer: null, pending: null })
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      clearTimeout(timer.current)
    }
  }, [])

  // İlk değişiklikte hemen; aralık dolmadan gelenler için sonunda tek bir tazeleme daha.
  const refreshSoon = useCallback(() => {
    const r = refresh.current
    r.pending = latest.current.projectId
    if (r.timer || !latest.current.enabled) return
    const run = () => {
      r.timer = null
      if (!latest.current.enabled || r.pending !== latest.current.projectId) return
      r.pending = null
      r.at = Date.now()
      void Promise.resolve(latest.current.refreshApp?.()).catch(() => {})
    }
    const wait = r.at + APP_REFRESH_MIN_MS - Date.now()
    if (wait <= 0) run()
    else r.timer = setTimeout(run, wait)
  }, [])

  // Yoklama durduğunda önceden planlanmış proje yenilemesini de ertele.
  useEffect(() => {
    const r = refresh.current
    if (enabled && projectId && r.pending === projectId) refreshSoon()
    return () => {
      clearTimeout(r.timer)
      r.timer = null
    }
  }, [enabled, projectId, refreshSoon])

  const check = useCallback(async () => {
    const at = latest.current
    if (busy.current || !at.enabled || !at.revision) return
    busy.current = true
    try {
      const res = await getDocumentRevision(at.projectId, at.docId)
      const now = latest.current
      if (!mounted.current || !now.enabled || now.projectId !== at.projectId) return
      // Bu arada başka belgeye geçildiyse ya da belge zaten bu hale okunduysa iş yok.
      if (now.docId !== at.docId || !res?.revision || res.revision === now.revision) return
      const before = now.nodes
      const fresh = await now.load({ silent: true })
      if (
        !mounted.current ||
        !fresh?.nodes ||
        latest.current.docId !== at.docId ||
        latest.current.projectId !== at.projectId
      )
        return
      refreshSoon()
      if (!latest.current.enabled) return
      const ids = changedNodeIds(before, fresh.nodes)
      const gone = before.filter((n) => !fresh.nodes.some((x) => x.id === n.id)).length
      if (!ids.length && !gone) return
      setMark({ docId: at.docId, ids: new Set(ids), count: ids.length + gone })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setMark({ docId: null, ids: NONE, count: 0 }), LIVE_MARK_MS)
    } finally {
      busy.current = false
    }
  }, [refreshSoon])

  useVisiblePolling(check, pollMs, { enabled: Boolean(enabled && projectId && docId && revision) })

  const here = mark.docId === docId
  return { changed: here ? mark.ids : NONE, count: here ? mark.count : 0 }
}
