// ============================================================================
//  useDocumentChanges.js — Belge sayfasının değişiklik izleme durumu (tek kaynak):
//   - "Değişiklikler" kipi (kullanıcı başına tercih; varsayılan kurala göre) ve paneli,
//   - karşılaştırma noktası (since) seçimi,
//   - değişiklik verisi (GET changes, belge başına TEK istek, düğüme göre dizinlenir; kendi
//     kayıtlarınızdan sonraki yenileme ertelenir, eski veri yenisi gelene dek görünür kalır),
//   - bekleyen değişiklik listesi (GET changes/pending?status=all),
//   - bakış damgası (POST visit, belge açılınca bir kez) ve "son bakışınızdan beri N" sayısı
//     (başkalarının değişiklikleri; panel açılınca sıfırlanır),
//   - kararlar (kabul / ret / geri çek / toplu / geri al): iyimser, hata olursa geri döner.
//  Sunucu `document.rights` göndermiyorsa (eski sunucu) hiçbir istek yapılmaz.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { useUiPref } from '../../../utils/uiPrefs.js'
import { emitNotice } from '../../../utils/notify.js'
import {
  acceptChange,
  changeErrorText,
  getDocumentApprovalView,
  getDocumentChanges,
  listPendingChanges,
  markDocumentVisit,
  rejectChange,
  resolveChanges,
  revertChange,
  withdrawChange,
} from '../../../services/documentChangesService.js'
import {
  buildEntries,
  buildNodeChanges,
  defaultModeOn,
  defaultSince,
  effectivePending,
  indexByNode,
  othersSinceCount,
  reuseUnchanged,
  sinceParam,
} from './changeModel.js'

export const SHOW_CHANGES_PREF = 'docShowChanges'
/** Belge yeniden okununca (ör. kendi otomatik kaydınız) değişiklik verisi bu kadar sessizlikten sonra tazelenir. */
export const CHANGES_REFRESH_DELAY = 1500
const STATUS_OF = { accept: 'accepted', reject: 'rejected', withdraw: 'withdrawn' }
const CALLS = { accept: acceptChange, reject: rejectChange, withdraw: withdrawChange }

function mapSet(prev, keys, value) {
  const next = new Map(prev)
  for (const k of keys) {
    if (value) next.set(k, value)
    else next.delete(k)
  }
  return next
}

export default function useDocumentChanges({
  projectId,
  docId,
  doc,
  nodes,
  byId,
  version,
  ready,
  me,
  onReload,
  t,
  fieldText = null,
}) {
  const rights = doc?.rights || null
  const { paused } = useDocumentWindow()
  const enabled = Boolean(ready && rights && projectId && docId)
  const isManager = Boolean(rights?.canManagePermissions || rights?.isManager)
  const hasPendingFlag = useMemo(() => nodes.some((n) => n.pendingChange), [nodes])

  // --- Kip ---------------------------------------------------------------------------------
  const [pref, setPref] = useUiPref(SHOW_CHANGES_PREF, null)
  const [modeOverride, setModeOverride] = useState(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [sinceSel, setSinceSel] = useState(null)
  const [visitSeen, setVisitSeen] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [overrides, setOverrides] = useState(() => new Map())
  const [resolving, setResolving] = useState(() => new Map())
  const [focusReq, setFocusReq] = useState(null)
  useEffect(() => {
    setModeOverride(null)
    setPanelOpen(false)
    setSinceSel(null)
    setVisitSeen(false)
    setDialog(null)
    setOverrides(new Map())
    setResolving(new Map())
    setFocusReq(null)
  }, [docId])
  const modeDefault = defaultModeOn(rights, hasPendingFlag)
  const modeOn = enabled && Boolean(modeOverride ?? (pref == null ? modeDefault : pref))
  const toggleMode = useCallback(() => {
    setModeOverride(null)
    setPref(!modeOn)
  }, [modeOn, setPref])

  const sel = sinceSel || { value: defaultSince(doc) }
  const since = sinceParam(sel)

  // --- Bakış damgası -------------------------------------------------------------------------
  const [visit, setVisit] = useState({ doc: null, done: false, count: 0 })
  const visitFor = useRef(null)
  const docRef = useRef(docId)
  docRef.current = docId
  const meRef = useRef(me)
  meRef.current = me
  useEffect(() => {
    // Belge başına TEK damga (StrictMode'un ikinci çalıştırması da yeniden damgalamaz).
    if (paused || !enabled || visitFor.current === docId) return
    visitFor.current = docId
    const current = () => docRef.current === docId
    ;(async () => {
      let previousAt = null
      try {
        previousAt = (await markDocumentVisit(projectId, docId))?.previousAt ?? null
      } catch {
        /* damga en iyi çabadır */
      }
      if (!current()) return
      setVisit({ doc: docId, done: true, count: 0 })
      if (!previousAt) return
      try {
        const res = await getDocumentChanges(projectId, docId, { since: 'visit' })
        if (current())
          setVisit({ doc: docId, done: true, count: othersSinceCount(res, meRef.current) })
      } catch {
        /* sayı yalnız kolaylıktır */
      }
    })()
  }, [paused, enabled, projectId, docId])
  const visitDone = visit.doc === docId && visit.done
  const visitCount = visitDone && !visitSeen ? visit.count : 0

  // --- Bekleyen değişiklik listesi ------------------------------------------------------------
  const needPending = enabled && (hasPendingFlag || modeOn || panelOpen)
  const [pendingState, setPendingState] = useState({ key: null, list: null })
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (paused || !needPending) return undefined
    const key = `${docId}:${version}:${retry}`
    let alive = true
    listPendingChanges(projectId, docId, 'all')
      .then((res) => {
        if (!alive) return
        const list = res?.changes || []
        setPendingState({ key, doc: docId, list })
        // Sunucu kararı gördüyse iyimser işaret düşer (hâlâ bekleyen olanlar kalır).
        const stillPending = new Set(list.filter((p) => p.status === 'pending').map((p) => p.id))
        setOverrides((prev) => {
          if (![...prev.keys()].some((id) => !stillPending.has(id))) return prev
          return new Map([...prev].filter(([id]) => stillPending.has(id)))
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [paused, needPending, projectId, docId, version, retry])
  const pendingAll = needPending && pendingState.doc === docId ? pendingState.list : null
  const pendingLoaded = Array.isArray(pendingAll)
  const pending = useMemo(() => effectivePending(pendingAll, overrides), [pendingAll, overrides])
  const pendingByNode = useMemo(() => indexByNode(pending), [pending])
  const pendingCount = pendingLoaded
    ? pending.length
    : nodes.reduce((s, n) => s + (n.pendingChange ? 1 : 0), 0)

  // --- Değişiklik verisi ----------------------------------------------------------------------
  const needChanges =
    enabled && (modeOn || panelOpen) && Boolean(since) && (sel.value !== 'visit' || visitDone)
  const [changesState, setChangesState] = useState({
    doc: null,
    since: null,
    status: 'idle',
    data: null,
  })
  const changesRef = useRef(changesState)
  changesRef.current = changesState
  useEffect(() => {
    if (paused || !needChanges) return undefined
    let alive = true
    const run = () =>
      getDocumentChanges(projectId, docId, { since })
        .then((data) => {
          if (!alive) return
          setChangesState({ doc: docId, since, status: 'ready', data })
          setResolving((prev) => (prev.size ? new Map() : prev))
        })
        .catch((error) => {
          if (alive) setChangesState({ doc: docId, since, status: 'error', data: null, error })
        })
    const cur = changesRef.current
    const have = cur.doc === docId && cur.since === since && cur.status === 'ready' && cur.data
    if (!have) {
      // İlk okuma (ya da yeni nokta / hata sonrası yeniden deneme): hemen.
      if (!(cur.doc === docId && cur.since === since && cur.status === 'loading'))
        setChangesState({ doc: docId, since, status: 'loading', data: null })
      run()
      return () => {
        alive = false
      }
    }
    // Belge yeniden okundu (çoğu kez kendi otomatik kaydınız): eski veri kalır, sessizce ertelenir.
    const timer = setTimeout(run, CHANGES_REFRESH_DELAY)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [paused, needChanges, projectId, docId, since, version, retry])
  const data =
    needChanges && changesState.doc === docId && changesState.since === since
      ? changesState.data
      : null
  const status = !needChanges
    ? 'idle'
    : changesState.doc === docId && changesState.since === since
      ? changesState.status
      : 'loading'
  const error = status === 'error' ? changesState.error : null
  const errorText = error ? changeErrorText(error, t) : ''
  /** Tarih seçimi boşaltıldı: istek yok, panel boş durum gösterir. */
  const needsDate = sel.value === 'date' && !since

  // --- Türetilmiş görünümler ------------------------------------------------------------------
  const placeLabel = useCallback(
    (parentId) => {
      if (!parentId) return t('bd.place.root')
      const p = byId.get(parentId)
      if (!p) return '—'
      return [p.number, p.heading || p.requirement?.text_id || p.testCase?.text_id]
        .filter(Boolean)
        .join(' ')
    },
    [byId, t],
  )
  const prevChanges = useRef(new Map())
  const nodeChanges = useMemo(() => {
    if (!enabled) return new Map()
    const map = buildNodeChanges({
      nodes,
      blocks: modeOn ? data?.blocks : null,
      pendingByNode,
      pendingLoaded,
      modeOn,
      me,
      isManager,
      placeLabel,
      fieldText,
    })
    for (const [id, kind] of resolving) {
      const c = map.get(id)
      if (c) map.set(id, { ...c, resolve: kind })
    }
    return reuseUnchanged(prevChanges.current, map)
  }, [
    enabled,
    nodes,
    data,
    pendingByNode,
    pendingLoaded,
    modeOn,
    me,
    isManager,
    placeLabel,
    resolving,
    fieldText,
  ])
  useEffect(() => {
    prevChanges.current = nodeChanges
  }, [nodeChanges])
  const removedBlocks = useMemo(
    () => (modeOn && data?.blocks ? data.blocks.filter((b) => b.change === 'removed') : []),
    [modeOn, data],
  )
  const entries = useMemo(
    () =>
      data
        ? buildEntries({
            blocks: data.blocks,
            pendingAll,
            overrides,
            byId,
            sinceAt: data.since?.at,
            me,
            isManager,
            fieldText,
          })
        : [],
    [data, pendingAll, overrides, byId, me, isManager, fieldText],
  )

  // --- Kararlar ------------------------------------------------------------------------------
  const fail = useCallback(
    (err) => emitNotice('toast.raw', 'error', { text: changeErrorText(err, t), code: err?.code }),
    [t],
  )
  const setOverride = useCallback(
    (ids, value) => setOverrides((prev) => mapSet(prev, ids, value)),
    [],
  )
  const setResolve = useCallback(
    (nodeIds, value) => setResolving((prev) => mapSet(prev, nodeIds.filter(Boolean), value)),
    [],
  )

  /**
   * Tekil karar. Ret önce not penceresini açar (opts.confirmed ile çağrılınca gönderir); pencere
   * istek başarıyla bitene dek açık kalır (hatada yazılan not kaybolmaz).
   */
  const act = useCallback(
    async (action, p, nodeId, opts = {}) => {
      if (!p?.id || !CALLS[action]) return false
      if (action === 'reject' && !opts.confirmed) {
        setDialog({ type: 'reject', p, nodeId })
        return false
      }
      setOverride([p.id], STATUS_OF[action])
      setResolve([nodeId], action === 'accept' ? 'accepted' : 'rejected')
      try {
        if (action === 'reject') await rejectChange(projectId, docId, p.id, opts.note)
        else await CALLS[action](projectId, docId, p.id)
      } catch (err) {
        setOverride([p.id], null)
        setResolve([nodeId], null)
        fail(err)
        return false
      }
      if (action === 'reject')
        setDialog((d) => (d?.type === 'reject' && d.p?.id === p.id ? null : d))
      emitNotice('toast.raw', 'success', { text: t(`bd.done.${action}`) })
      await onReload?.()
      return true
    },
    [projectId, docId, t, fail, onReload, setOverride, setResolve],
  )

  /** Toplu karar için onay penceresi: scope { all: true } | { userId, name }. Sayılan kimlikler gider. */
  const askBulk = useCallback(
    (action, scope) => {
      const matches = pending.filter(
        (p) => !scope?.userId || (p.authors || []).some((a) => a.userId === scope.userId),
      )
      const own = matches.filter((p) => (p.authors || []).some((a) => a.userId === me))
      const ids = matches.filter((p) => !own.includes(p)).map((p) => p.id)
      setDialog({ type: 'bulk', action, scope, ids, own: own.length })
    },
    [pending, me],
  )
  const runBulk = useCallback(
    async ({ action, ids }, note) => {
      if (!ids?.length) return false
      const nodeIds = pending.filter((p) => ids.includes(p.id)).map((p) => p.nodeId)
      setOverride(ids, STATUS_OF[action])
      setResolve(nodeIds, action === 'accept' ? 'accepted' : 'rejected')
      try {
        // Pencerenin saydığı kimlikler gönderilir (arada gelen yeni değişiklik karara girmez).
        const res = await resolveChanges(projectId, docId, action, { ids }, note)
        emitNotice('toast.raw', 'success', {
          text: t('bd.done.bulk', { n: res?.resolved?.length ?? ids.length }),
        })
      } catch (err) {
        setOverride(ids, null)
        setResolve(nodeIds, null)
        fail(err)
        return false
      }
      setDialog(null)
      await onReload?.()
      return true
    },
    [pending, projectId, docId, t, fail, onReload, setOverride, setResolve],
  )

  const askRevert = useCallback((entry) => setDialog({ type: 'revert', entry }), [])
  const runRevert = useCallback(
    async (entry) => {
      try {
        await revertChange(projectId, docId, { nodeId: entry.nodeId, since })
      } catch (err) {
        fail(err)
        return false
      }
      setDialog(null)
      emitNotice('toast.raw', 'success', { text: t('bd.done.revert') })
      await onReload?.()
      return true
    },
    [projectId, docId, since, t, fail, onReload],
  )

  // --- Panel ----------------------------------------------------------------------------------
  /** Onay paneli, bildirimler ve kenar çizgisi buradan açar: opts { sinceMyDecision?, since?, focus? }. */
  const openChanges = useCallback(
    async (opts = {}) => {
      setPanelOpen(true)
      setVisitSeen(true)
      if (opts.focus) setFocusReq({ nodeId: opts.focus, at: Date.now() })
      if (opts.since) {
        setSinceSel({ value: 'mine', at: opts.since })
        return
      }
      if (!opts.sinceMyDecision || !enabled) return
      try {
        const view = await getDocumentApprovalView(projectId, docId)
        const at = view?.myDecision?.decidedAt
        if (at) setSinceSel({ value: 'mine', at })
      } catch {
        /* süzgeç kurulamazsa panel varsayılan noktayla açık kalır */
      }
    },
    [enabled, projectId, docId],
  )
  /**
   * Başlıktaki tek "Değişiklikler" denetimi: kapalıyken kipi ve paneli açar (son bakıştan beri
   * başkalarının değişikliği varsa o noktadan); kip açık ama panel kapalıyken paneli açar; ikisi de
   * açıkken ikisini de kapatır.
   */
  const toggleChanges = useCallback(() => {
    if (modeOn && panelOpen) {
      setModeOverride(null)
      setPref(false)
      setPanelOpen(false)
      return false
    }
    if (!modeOn) {
      setModeOverride(null)
      setPref(true)
    }
    if (visitCount > 0 && !sinceSel) setSinceSel({ value: 'visit' })
    setVisitSeen(true)
    setPanelOpen(true)
    return true
  }, [modeOn, panelOpen, setPref, visitCount, sinceSel])

  return {
    enabled,
    rights,
    isManager,
    me,
    modeOn,
    modeDefault,
    toggleMode,
    toggleChanges,
    sinceSel: sel,
    setSinceSel,
    since,
    needsDate,
    data,
    status,
    error,
    errorText,
    retry: () => setRetry((n) => n + 1),
    pending,
    pendingAll,
    pendingCount,
    nodeChanges,
    removedBlocks,
    entries,
    panelOpen,
    setPanelOpen,
    openChanges,
    focusReq,
    act,
    askBulk,
    runBulk,
    askRevert,
    runRevert,
    dialog,
    closeDialog: () => setDialog(null),
    visitCount,
  }
}
