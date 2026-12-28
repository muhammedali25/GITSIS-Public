import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import { FILL_PAGE } from '../../components/common/pageClasses.js'
// Belge haritası belge çiftini, check-bulk ise izinli madde uçlarını belirler.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { canUnlinkLink, linkEndpoints, removeBlockText } from '../../utils/linkPermissions.js'
import { getModel } from '../../utils/dataModelStore.js'
import { documentMenus } from '../../i18n/documentMenus.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDocumentMap } from '../../services/documentMapService.js'
import { getItemPlacement } from '../../services/reviewService.js'
import { Button } from '../../components/ui/index.js'
import LinkPane from '../../components/links/LinkPane.jsx'
import PaneDivider, { usePaneSplit } from '../../components/links/PaneDivider.jsx'
import LinkDropDialog, { reasonText } from '../../components/links/LinkDropDialog.jsx'
import LinkEventLine from '../../components/links/LinkEventLine.jsx'
import LinkDetailDialog from '../../components/links/LinkDetailDialog.jsx'
import { getSpecDocument } from '../../services/specDocumentsService.js'
import { checkLinksBulk } from '../../services/linkOpsService.js'
import LinkSuggestions from './LinkSuggestions.jsx'
import LinkFlow from './LinkFlow.jsx'
import { flowEnds, satisfactionSentence } from '../../components/links/linkFlow.js'
import { emitNotice } from '../../utils/notify.js'
import {
  buildRows,
  capTargets,
  clickSelection,
  counterpartMap,
  dropStateOf,
  filterRows,
  idsInRows,
  linkEventOf,
  neighborDocuments,
  mappedDirections,
  workbenchPairs,
  parseBackParam,
  parseSource,
  WORKBENCH_GAPS,
  rowsForSource,
  selectionGroup,
  summarizeDrag,
} from '../../utils/linkWorkbench.js'

const EMPTY = []

/** Belge seçiciyse belgedeki öğe kimlikleri (tek istek; başka seçimde istek yok). */
function useDocItems(projectId, source) {
  const { kind, key } = parseSource(source)
  const docId = kind === 'doc' ? key : null
  const [state, setState] = useState({ docId: null, ids: null, loading: false, error: '' })
  useEffect(() => {
    if (!docId || !projectId) {
      setState({ docId: null, ids: null, loading: false, error: '' })
      return undefined
    }
    let stop = false
    setState({ docId, ids: null, loading: true, error: '' })
    getSpecDocument(projectId, docId)
      .then((res) => {
        if (stop) return
        const ids = new Set()
        for (const n of res?.nodes || []) {
          if (n.requirementId) ids.add(n.requirementId)
          if (n.testCaseId) ids.add(n.testCaseId)
        }
        setState({ docId, ids, loading: false, error: '' })
      })
      .catch((err) => {
        if (!stop) setState({ docId, ids: null, loading: false, error: err?.message || '' })
      })
    return () => {
      stop = true
    }
  }, [projectId, docId])
  return docId && state.docId === docId ? state : { ids: null, loading: Boolean(docId), error: '' }
}

export default function LinkWorkbenchPage({ onNavigate }) {
  const app = useApp()
  return <Workbench key={app.projectId} app={app} onNavigate={onNavigate} />
}

function Workbench({ app, onNavigate }) {
  const { t } = useLang()
  const panesRef = useRef(null)
  const auth = useAuthOptional()
  // Hiç bağ kuramayan kişiye bağlama yönergesi ve düğmesi gösterilmez. Sayfa bağları okumaya yarar.
  const readsOnly =
    auth?.accessStatus === 'ready' &&
    !['link_satisfies', 'link_verifies', 'link_assigned'].some((key) => auth.can(key))
  const labels = documentMenus(t('lang.code'))
  const leftFocus = useRef(null)
  const rightFocus = useRef(null)
  const split = usePaneSplit(panesRef)
  const { projectId, requirements = EMPTY, testCases = EMPTY, links = EMPTY } = app
  const [mapResult, setMap] = useState(null)
  const map = mapResult?.projectId === projectId ? mapResult : null
  useEffect(() => {
    if (!projectId) return
    let stop = false
    getDocumentMap(projectId)
      .then((data) => {
        if (!stop) setMap({ ...data, projectId })
      })
      .catch(() => {
        if (!stop) setMap({ failed: true, projectId })
      })
    return () => {
      stop = true
    }
  }, [projectId])
  const { documents = EMPTY, links: edges = EMPTY } = map || {}
  const mapState = { loading: !map, error: map?.failed ? t('lw.src.error') : '' }
  const rows = useMemo(
    () => buildRows({ requirements, testCases, links }),
    [requirements, testCases, links],
  )
  const rowsById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])
  const linksById = useMemo(
    () =>
      new Map(
        links.filter((l) => rowsById.has(l.fromId) && rowsById.has(l.toId)).map((l) => [l.id, l]),
      ),
    [links, rowsById],
  )
  const endpoints = useMemo(
    () => linkEndpoints({ requirements, testCases }),
    [requirements, testCases],
  )
  const mayRemove = (link) =>
    Boolean(link && canUnlinkLink({ model: getModel(), auth, link, endpoints }))
  // 'owner' ve 'stage' yalnız kaldırmayı engeller, gerekçe metni yazılabilir.
  const mayChange = (link) => mayRemove(link) || ['owner', 'stage'].includes(link?.removeBlock)

  // Başkasının kurduğu bağ: sayfaya girişte ve pencere öne gelince bağlar sunucudan okunur.
  const { refreshTrace } = app
  const dragging = useRef(false)
  useEffect(() => {
    // Pencere öne gelince iki olay birlikte gelebilir: okuma sürerken yenisi başlamaz.
    let reading = false
    const read = async () => {
      if (reading) return
      reading = true
      try {
        await refreshTrace?.()
      } finally {
        reading = false
      }
    }
    read()
    const onFront = () => {
      if (document.visibilityState !== 'hidden' && !dragging.current) read()
    }
    window.addEventListener('focus', onFront)
    document.addEventListener('visibilitychange', onFront)
    return () => {
      window.removeEventListener('focus', onFront)
      document.removeEventListener('visibilitychange', onFront)
    }
  }, [refreshTrace])

  // --- Paneller -----------------------------------------------------------------------------------
  const [leftSrc, setLeftSrc] = useState(null)
  const [rightSrc, setRightSrc] = useState(null)
  const leftSource = documents.some((d) => leftSrc === 'doc:' + d.id) ? leftSrc : ''
  const neighbors = useMemo(
    () => neighborDocuments(documents, edges, parseSource(leftSource).key),
    [documents, edges, leftSource],
  )
  const rightSource =
    neighbors.length === 1
      ? 'doc:' + neighbors[0].id
      : neighbors.some((d) => rightSrc === 'doc:' + d.id)
        ? rightSrc
        : ''
  const forwardEdges = useMemo(
    () => mappedDirections(edges, parseSource(leftSource).key, parseSource(rightSource).key),
    [edges, leftSource, rightSource],
  )
  const reverseEdges = useMemo(
    () => mappedDirections(edges, parseSource(rightSource).key, parseSource(leftSource).key),
    [edges, leftSource, rightSource],
  )
  const [leftQ, setLeftQ] = useState('')
  const [rightQ, setRightQ] = useState('')
  // Boşluk süzgeci: '' | none (hiç bağı olmayanlar) | noParent | noTest (utils/linkWorkbench ROW_GAP_FILTERS).
  const [leftGap, setLeftGap] = useState('')
  const [rightGap, setRightGap] = useState('')
  // --- `?source=` ön seçimi (bir kez) -----------------------------------------------------------
  const [params, setParams] = useSearchParams()
  const sourceParam = params.get('source') || ''
  // Eksikten gelindiyse (matris / Bağsız maddeler raporu): eksik türü ve dönüş yeri.
  const gapParam = WORKBENCH_GAPS.includes(params.get('gap')) ? params.get('gap') : ''
  const back = parseBackParam(params.get('back'))
  const [prefill, setPrefill] = useState(null) // { id, status: 'done' | 'missing' }
  const leftDocs = useDocItems(projectId, leftSource)
  const rightDocs = useDocItems(projectId, rightSource)

  const leftAll = useMemo(
    () => rowsForSource(rows, leftSource, leftDocs.ids, edges),
    [rows, leftSource, leftDocs.ids, edges],
  )
  const rightAll = useMemo(
    () => rowsForSource(rows, rightSource, rightDocs.ids, edges),
    [rows, rightSource, rightDocs.ids, edges],
  )
  const leftRows = useMemo(
    () => filterRows(leftAll, { q: leftQ, gap: leftGap }),
    [leftAll, leftQ, leftGap],
  )
  const rightRows = useMemo(
    () => filterRows(rightAll, { q: rightQ, gap: rightGap }),
    [rightAll, rightQ, rightGap],
  )

  // --- Seçim -----------------------------------------------------------------------------------------
  const [selSrc, setSelSrc] = useState(() => new Set())
  const [suggestFor, setSuggestFor] = useState(null)
  const [selTgt, setSelTgt] = useState(() => new Set())
  // Arama ve süzgeç işaretleri silmez: madde dokümanda durdukça seçili kalır. Gizli kalanların
  // sayısı panelde yazar, pencere bütün çiftleri kurmadan önce gösterir.
  const srcIds = useMemo(() => idsInRows(selSrc, leftAll), [selSrc, leftAll])
  const tgtIds = useMemo(() => idsInRows(selTgt, rightAll), [selTgt, rightAll])
  const targetId = tgtIds.length === 1 ? tgtIds[0] : null
  const toggleSrc = useCallback((id, forceOn = false) => {
    setSelSrc((s) => {
      const n = new Set(s)
      if (n.has(id) && !forceOn) n.delete(id)
      else n.add(id)
      return n
    })
  }, [])
  const selectOnlySrc = useCallback((id) => setSelSrc(new Set([id])), [])
  const clickSrc = useCallback((id) => setSelSrc((s) => clickSelection(s, id)), [])
  const selectAllSrc = useCallback((ids) => setSelSrc((s) => new Set([...s, ...ids])), [])
  const clearSrc = useCallback(() => setSelSrc(new Set()), [])
  const toggleTgt = useCallback((id, forceOn = false) => {
    setSelTgt((s) => {
      const n = new Set(s)
      if (n.has(id) && !forceOn) n.delete(id)
      else n.add(id)
      return n
    })
  }, [])
  const selectOnlyTgt = useCallback((id) => setSelTgt(new Set([id])), [])
  const clickTgt = useCallback((id) => setSelTgt((s) => clickSelection(s, id)), [])
  const selectAllTgt = useCallback((ids) => setSelTgt((s) => new Set([...s, ...ids])), [])
  const clearTgt = useCallback(() => setSelTgt(new Set()), [])
  const suggestionKey =
    srcIds.length === 1 && rightDocs.ids && forwardEdges.size
      ? JSON.stringify([projectId, leftSource, rightSource, srcIds[0]])
      : null
  useEffect(() => setSuggestFor(null), [suggestionKey])

  const [drag, setDrag] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailField, setDetailField] = useState(null)
  const visibleLink = detail && linksById.get(detail.id)
  const [linkEvent, setLinkEvent] = useState(null)
  const dragToken = useRef(0)
  const onDragEnd = useCallback(() => {
    dragToken.current += 1
    dragging.current = false
    setDrag(null)
  }, [])
  // Satır dışına bırakma da yakalanır (Esc'te `drop` olmaz, ileti çıkmaz). Sürüklenen satır bu arada
  // çizimden kalkarsa `dragend` gelmez: düğme bırakılmış ilk fare hareketi sürüklemeyi bitirir.
  const dragActive = Boolean(drag)
  const dragIds = drag?.ids
  useEffect(() => {
    if (!dragActive) return undefined
    const onTargetRow = (e) => Boolean(e.target?.closest?.('tr[data-drop-state]'))
    const onOver = (e) => {
      if (onTargetRow(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    }
    const onDrop = (e) => {
      if (onTargetRow(e)) return
      e.preventDefault()
      const own = e.target?.closest?.('tr[data-row-id]')?.getAttribute('data-row-id')
      onDragEnd()
      if (!dragIds.includes(own)) emitNotice('lw.drop.miss', 'info')
    }
    const onMove = (e) => {
      if (e.buttons === 0) onDragEnd()
    }
    window.addEventListener('dragenter', onOver, true)
    window.addEventListener('dragover', onOver, true)
    window.addEventListener('drop', onDrop, true)
    window.addEventListener('dragend', onDragEnd)
    window.addEventListener('mousemove', onMove)
    return () => {
      window.removeEventListener('dragenter', onOver, true)
      window.removeEventListener('dragover', onOver, true)
      window.removeEventListener('drop', onDrop, true)
      window.removeEventListener('dragend', onDragEnd)
      window.removeEventListener('mousemove', onMove)
    }
  }, [dragActive, dragIds, onDragEnd])
  const resetPair = useCallback(() => {
    onDragEnd()
    clearTgt()
    setRightSrc('')
    setRightQ('')
    setRightGap('')
    setDialog(null)
    setDetail(null)
    setLinkEvent(null)
  }, [onDragEnd, clearTgt])

  const leftDocParam = params.get('leftDoc') || ''
  const rightDocParam = params.get('rightDoc') || ''
  const sourceKind = rowsById.get(sourceParam)?.kind
  const loaded = Boolean(projectId) && app.loadedProjectId === projectId && !app.loading
  const [preload, setPreload] = useState(null)
  const clearParams = useCallback(() => {
    setPreload(null)
    setPrefill(null)
    if (!sourceParam && !leftDocParam && !rightDocParam) return
    const next = new URLSearchParams(params)
    for (const key of ['source', 'gap', 'back', 'leftDoc', 'rightDoc', 'linkType', 'linkDir'])
      next.delete(key)
    setParams(next, { replace: true })
  }, [sourceParam, leftDocParam, rightDocParam, params, setParams])

  // Bir yerleşim yanıtı sonraki adresin veya kullanıcının yeni seçiminin üzerine yazamaz.
  useEffect(() => {
    if (!map || (!sourceParam && !leftDocParam)) return
    resetPair()
    setPrefill(null)
    setPreload(null)
    setLeftSrc('')
    setLeftGap('')
    setLeftQ('')
    clearSrc()
    let stop = false
    const selectDocs = (id) => {
      if (stop) return
      const left = documents.find((d) => d.id === id)
      const right = neighborDocuments(documents, edges, id).find((d) => d.id === rightDocParam)
      if (!left || (rightDocParam && !right)) {
        if (sourceParam && !left) {
          setPrefill({ id: sourceParam, status: 'unplaced' })
          return
        }
        setPreload({ status: 'missing' })
        if (!sourceParam) return
      }
      setLeftSrc('doc:' + left.id)
      if (right) setRightSrc('doc:' + right.id)
      if (sourceParam) setPrefill({ id: sourceParam, status: 'pending' })
      else if (right) setPreload({ status: 'done', left: left.code, right: right.code })
    }
    if (!sourceParam) selectDocs(leftDocParam)
    else if (sourceKind) {
      getItemPlacement(projectId, sourceKind === 'test' ? 'testcase' : 'requirement', sourceParam)
        .then((placement) => selectDocs(placement?.documentId))
        .catch(() => {
          if (!stop) setPrefill({ id: sourceParam, status: 'missing' })
        })
    }
    return () => {
      stop = true
    }
  }, [
    projectId,
    map,
    documents,
    edges,
    sourceParam,
    sourceKind,
    leftDocParam,
    rightDocParam,
    resetPair,
    clearSrc,
  ])

  useEffect(() => {
    if (prefill?.status !== 'pending' || leftDocs.loading || prefill.id !== sourceParam) return
    if (!leftDocs.ids?.has(sourceParam)) {
      setPrefill({ id: sourceParam, status: 'unplaced' })
      return
    }
    selectOnlySrc(sourceParam)
    setPrefill({ id: sourceParam, status: 'done' })
  }, [prefill, sourceParam, leftDocs.loading, leftDocs.ids, selectOnlySrc])

  const prefilled = prefill?.id === sourceParam && prefill.status === 'done'
  useEffect(() => {
    if (prefilled && !selSrc.has(sourceParam)) clearParams()
  }, [prefilled, selSrc, sourceParam, clearParams])
  const preferredType = preload?.status === 'done' || prefilled ? params.get('linkType') || '' : ''
  const preferredDirection = preferredType ? params.get('linkDir') || '' : ''

  // Seçili öğenin mevcut bağlarının karşı uçları diğer panelde vurgulanır.
  const leftCounterparts = useMemo(() => counterpartMap(links, tgtIds), [links, tgtIds])
  const rightCounterparts = useMemo(() => counterpartMap(links, srcIds), [links, srcIds])

  // --- Sürükleme ---------------------------------------------------------------------------------------
  const onDragStart = useCallback(
    (e, row, side) => {
      const fromLeft = side === 'source'
      const targets = fromLeft ? rightRows : leftRows
      if (!targets.length) {
        e.preventDefault()
        emitNotice('lw.drag.noTarget', 'info')
        return
      }
      const ids = selectionGroup(fromLeft ? srcIds : tgtIds, row.id)
      const token = ++dragToken.current
      try {
        e.dataTransfer.effectAllowed = 'linkMove'
        e.dataTransfer.setData('text/plain', ids.join(','))
        if (e.dataTransfer.setDragImage) {
          const ghost = document.createElement('div')
          ghost.textContent =
            (ids.length === 1 && [row.code, row.title].filter(Boolean).join(' · ')) ||
            t('lw.drag.ghost', { n: ids.length })
          ghost.style.cssText =
            'position:fixed;top:0;left:0;pointer-events:none;max-width:320px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:8px 12px;border-radius:8px;background:#25365d;color:#fff;border:1px solid #95adfd;font:600 13px system-ui'
          document.body.appendChild(ghost)
          e.dataTransfer.setDragImage(ghost, 8, 8)
          setTimeout(() => ghost.remove(), 0)
        }
      } catch {
        /* sürükleme verisi yazılamadı: durum üst bileşende tutulur */
      }
      const cap = capTargets(
        ids.length,
        targets.map((r) => r.id),
      )
      dragging.current = true
      setDrag({ token, side, ids, status: 'loading', summary: null, truncated: cap.truncated })
      // TEK toplu ön bilgi isteği: fare satırların üstünden geçtikçe istek atılmaz.
      checkLinksBulk(projectId, { sourceIds: ids, targetIds: cap.ids })
        .then((res) =>
          setDrag((d) =>
            d && d.token === token
              ? {
                  ...d,
                  status: 'ready',
                  summary: summarizeDrag(
                    workbenchPairs(res?.pairs, fromLeft ? forwardEdges : reverseEdges),
                  ),
                }
              : d,
          ),
        )
        .catch(() => setDrag((d) => (d && d.token === token ? { ...d, status: 'error' } : d)))
    },
    [leftRows, rightRows, srcIds, tgtIds, projectId, t, forwardEdges, reverseEdges],
  )
  const draggingSet = useMemo(() => new Set(dragIds), [dragIds])
  const dropInfo = useCallback(
    (row) => {
      if (!drag) return null
      const d = dropStateOf(row, { summary: drag.summary })
      return {
        state: d.state,
        text: d.reason ? reasonText(t, d.reason) : '',
        ok: d.ok,
        total: d.total,
      }
    },
    [drag, t],
  )

  // --- Pencereler --------------------------------------------------------------------------------------
  // `reverse`: kaynaklar sağ, hedefler sol paneldedir (sağdan sola sürükleme).
  const openDialog = useCallback((sourceIds, targetIds, reverse = false) => {
    if (sourceIds.length && targetIds.length) setDialog({ sourceIds, targetIds, reverse })
  }, [])
  const onDropRow = useCallback(
    (e, row, side) => {
      if (!drag || drag.side === side || drag.token !== dragToken.current) return
      onDragEnd()
      const reverse = side === 'source'
      const others = selectionGroup(reverse ? srcIds : tgtIds, row.id)
      const info = drag.summary?.get(row.id)
      // Tek çift bağlanamıyorsa pencere açılmaz, nedeni kısa iletiyle yazılır.
      if (drag.ids.length === 1 && others.length === 1 && info?.state === 'none') {
        emitNotice('lw.drop.blocked', 'info', {
          code: row.code,
          reason: reasonText(t, info.reasons[0] || 'NO_RULE'),
        })
        return
      }
      openDialog(drag.ids, others, reverse)
    },
    [drag, onDragEnd, srcIds, tgtIds, openDialog, t],
  )
  const refresh = useCallback(() => app.refresh?.(), [app])
  const eventKey = useRef(0)
  const showEvent = useCallback(
    (kind, changed, pair) => {
      const ends = changed.map(flowEnds)
      eventKey.current += 1
      const event = linkEventOf(
        kind,
        ends.map(([from]) => from),
        ends.map(([, to]) => to),
        rowsById,
        eventKey.current,
      )
      // Drag can start in either pane, independently of the chosen relation.
      if (event && pair) {
        const targets = new Set(pair.targetIds)
        event.pairs = ends.map(([from, to]) => ({
          from,
          to,
          fromLeft: targets.has(pair.reverse ? from : to),
        }))
      }
      setLinkEvent(event)
    },
    [rowsById],
  )
  const bind = () => openDialog(srcIds, tgtIds)
  // Klavye: karşı panelde işaret varken satırda Enter, sürükleyip o satıra bırakmakla aynıdır.
  const onEnter = (side, row) => {
    const source = side === 'source'
    const ids = source ? selectionGroup(srcIds, row.id) : srcIds
    const tids = source ? tgtIds : selectionGroup(tgtIds, row.id)
    if (!ids.length || !tids.length) return false
    openDialog(ids, tids)
    return true
  }

  // "Karşı Satırı Göster": satır süzgeçte gizliyse süzgeç kalkar, yeniden çizimden sonra gidilir.
  const [reveal, setReveal] = useState(null) // { source, id }
  const showOther = (source, id) => {
    if ((source ? leftFocus : rightFocus).current?.focusRow(id)) return
    if (!(source ? leftAll : rightAll).some((r) => r.id === id)) {
      emitNotice('lw.row.missing', 'info')
      return
    }
    if (source) {
      setLeftQ('')
      setLeftGap('')
    } else {
      setRightQ('')
      setRightGap('')
    }
    setReveal({ source, id })
  }
  useEffect(() => {
    if (!reveal) return
    setReveal(null)
    const pane = reveal.source ? leftFocus : rightFocus
    if (!pane.current?.focusRow(reveal.id)) emitNotice('lw.row.missing', 'info')
  }, [reveal])

  useEffect(() => {
    if (srcIds.length !== selSrc.size) setSelSrc(new Set(srcIds))
    if (tgtIds.length !== selTgt.size) setSelTgt(new Set(tgtIds))
  }, [srcIds, selSrc.size, tgtIds, selTgt.size])

  useEffect(() => {
    if (drag && drag.ids.some((id) => !rowsById.has(id))) onDragEnd()
    if (dialog && [...dialog.targetIds, ...dialog.sourceIds].some((id) => !rowsById.has(id))) {
      setDialog(null)
    }
  }, [drag, dialog, rowsById, onDragEnd])

  const openLink = useCallback(
    (c, field = null) => {
      const l = linksById.get(c.linkId)
      if (l) {
        setDetailField(field)
        setDetail(l)
      }
    },
    [linksById],
  )

  const rowActions = (side, row, connections) => {
    const source = side === 'source'
    const ids = source ? selectionGroup(srcIds, row.id) : srcIds
    const tids = source ? tgtIds : selectionGroup(tgtIds, row.id)
    const count = Math.max(ids.length, tids.length)
    const choose = () => {
      if (source) {
        if (!selSrc.has(row.id)) selectOnlySrc(row.id)
      } else if (!selTgt.has(row.id)) selectOnlyTgt(row.id)
    }
    const only = connections?.length === 1 && connections[0]
    return [
      { key: 'select', label: source ? labels.source : labels.target, onSelect: choose },
      {
        key: 'preview',
        label: labels.previewLinks + (count > 1 ? ` (${count})` : ''),
        disabled: !ids.length || !tids.length,
        reason: !ids.length
          ? t('lw.bar.needSource')
          : !tids.length
            ? t('lw.bar.needTarget')
            : undefined,
        onSelect: () => {
          choose()
          openDialog(ids, tids)
        },
      },
      only &&
        linksById.has(only.linkId) && {
          key: 'detail',
          label: labels.detail,
          onSelect: () => openLink(only),
        },
    ]
  }
  const linkActions = (side, c) => {
    const link = linksById.get(c.linkId)
    if (!link) return null
    const other = rowsById.get(c.focusId)
    const change = mayChange(link)
    const removable = mayRemove(link)
    return {
      sentence: satisfactionSentence(link, (id) => rowsById.get(id)?.code, t),
      label: [rowsById.get(link.fromId).code, rowsById.get(link.toId).code].join(' → '),
      items: [
        { key: 'detail', label: labels.detail, onSelect: () => openLink(c) },
        other && {
          key: 'other',
          label: labels.other + ' · ' + other.code,
          onSelect: () => showOther(side !== 'source', other.id),
        },
        link.isSuspect && {
          key: 'suspect',
          label: labels.suspect,
          onSelect: () => openLink(c, 'suspect'),
        },
        change && {
          key: 'rationale',
          label: labels.rationale,
          onSelect: () => openLink(c, 'rationale'),
        },
        (removable || link.removeBlock) && {
          key: 'unlink',
          label: labels.unlink,
          separatorBefore: true,
          danger: true,
          disabled: !removable,
          reason: removable ? undefined : blockText(link),
          onSelect: () => openLink(c, 'remove'),
        },
      ],
    }
  }
  const blockText = (link) => removeBlockText(t, link, rowsById.get(link?.toId)?.code)
  const targetRow = targetId ? rowsById.get(targetId) : null
  const ready = srcIds.length > 0 && tgtIds.length > 0
  const existing = ready && srcIds.length === 1 && rightCounterparts.get(targetId)?.[0]
  const marked = srcIds.length > 0 || tgtIds.length > 0
  const dragText =
    drag &&
    t(
      drag.status === 'loading'
        ? 'lw.drag.loading'
        : drag.status === 'error'
          ? 'lw.drag.error'
          : drag.truncated
            ? 'lw.drag.truncated'
            : 'lw.drag.ready',
      { n: drag.ids.length },
    )
  const prefillMissing =
    sourceParam &&
    ((!sourceKind && loaded) || ['missing', 'unplaced'].includes(prefill?.status)) &&
    t(prefill?.status === 'unplaced' ? 'lw.src.noPlacement' : 'lmp.lw.sourceMissing')
  // Sürükleme, son bağ olayı ve ön seçim aynı sabit yükseklikteki satırı paylaşır, liste kaymaz.
  const strip = Boolean(linkEvent || prefilled || prefillMissing || preload?.status)
  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 ${FILL_PAGE}`} data-testid="link-workbench">
      <div className="gx-page-bar">
        <HeadingHelp
          title={t('lw.title')}
          help={readsOnly ? t('lw.sub') : `${t('lw.sub')} ${t('lw.hint')}`}
        >
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('lw.title')}</h1>
        </HeadingHelp>
        {/* Olay satırı başlık çubuğunda durur: yazı gelip gidince listeler kaymaz. */}
        <div
          className="flex h-8 min-w-0 flex-1 items-center gap-x-3 overflow-hidden text-[13px] leading-4 text-ui-text-2 max-sm:order-last max-sm:h-auto max-sm:basis-full"
          data-testid="lw-strip"
        >
          <span
            role="status"
            aria-live="polite"
            className={strip && !drag ? 'sr-only' : 'line-clamp-2'}
            data-testid="lw-drag-hint"
          >
            {dragText}
          </span>
          {!drag && (
            <>
              {linkEvent && (
                <span className="min-w-0 truncate" data-testid="lw-event">
                  <LinkEventLine event={linkEvent} />
                </span>
              )}
              {prefilled && (
                <span
                  className="flex min-w-0 items-center gap-x-2 whitespace-nowrap"
                  data-testid={gapParam ? 'lw-gap-strip' : undefined}
                >
                  {gapParam && (
                    <span className="font-semibold text-ui-warn" data-testid="lw-gap">
                      {t('ec.lw.gap', { gap: t(`ec.gap.${gapParam}`) })}
                    </span>
                  )}
                  <span role="status" className="truncate text-ui-info" data-testid="lw-prefill">
                    {t('lmp.lw.prefilled', { code: rowsById.get(sourceParam)?.code })}
                  </span>
                  {back && onNavigate && (
                    <button
                      type="button"
                      className="ui-focus font-semibold text-ui-accent-soft-fg underline"
                      onClick={() => onNavigate(back.page, back.search)}
                      data-testid="lw-back"
                    >
                      {t(back.page === 'coverage' ? 'ec.lw.backReport' : 'ec.lw.backMatrix')}
                    </button>
                  )}
                </span>
              )}
              {prefillMissing && (
                <span role="status" className="text-ui-warn" data-testid="lw-prefill-missing">
                  {prefillMissing}
                </span>
              )}
              {preload?.status === 'done' && !linkEvent && (
                <span role="status" className="text-ui-info" data-testid="lw-preload">
                  {t('lw.preload.done', { left: preload.left, right: preload.right })}
                </span>
              )}
              {preload?.status === 'missing' && (
                <span role="status" className="text-ui-warn" data-testid="lw-preload-missing">
                  {t('lw.preload.missing')}
                </span>
              )}
            </>
          )}
        </div>
        {/* Düğmelerin yeri baştan ayrılır: işaretleyince çubuk büyümez, liste kaymaz. */}
        <div
          className="flex h-8 min-w-0 items-center justify-end gap-2 max-sm:basis-full max-sm:justify-between"
          data-testid="lw-bar"
        >
          <span
            className="min-w-0 truncate text-[13px] text-ui-text-2"
            role="status"
            data-testid="lw-summary"
          >
            {readsOnly
              ? t('lw.readsOnly')
              : ready
                ? targetId
                  ? t('lw.bar.ready', { n: srcIds.length, target: targetRow?.code || '' })
                  : t('lw.bar.readyMany', { n: srcIds.length, m: tgtIds.length })
                : srcIds.length === 0
                  ? t('lw.bar.needSource')
                  : t('lw.bar.needTarget')}
          </span>
          {marked && (
            <Button
              onClick={() => {
                clearSrc()
                clearTgt()
                setSuggestFor(null)
                setLinkEvent(null)
              }}
            >
              {t('lw.bar.clearSelection')}
            </Button>
          )}
          {suggestionKey && (
            <Button
              aria-expanded={suggestFor === suggestionKey}
              onClick={() => setSuggestFor(suggestFor === suggestionKey ? null : suggestionKey)}
            >
              {t(
                suggestFor === suggestionKey ? 'lw.bar.hideSuggestions' : 'lw.bar.showSuggestions',
              )}
            </Button>
          )}
          {(!readsOnly || existing) && (
            <Button
              variant="soft"
              disabled={!ready}
              onClick={existing ? () => openLink(existing) : bind}
              data-testid="lw-bind"
            >
              {existing ? t('lw.bar.inspectExisting') : t('lw.bar.bind')}
            </Button>
          )}
        </div>
      </div>
      {suggestionKey && suggestFor === suggestionKey && (
        <LinkSuggestions
          key={JSON.stringify([projectId, srcIds[0], rightSource])}
          projectId={projectId}
          sourceId={srcIds[0]}
          sourceCode={rowsById.get(srcIds[0])?.code || ''}
          rightSource={rightSource}
          rightLabel={neighbors.find((d) => 'doc:' + d.id === rightSource)?.code}
          directions={forwardEdges}
          onDismiss={() => setSuggestFor(null)}
          visibleRows={rightRows}
          refreshKey={links
            .filter((l) => l.fromId === srcIds[0] || l.toId === srcIds[0])
            .map((l) => l.id)
            .join(',')}
          onBind={(id) =>
            rightDocs.ids.has(id) && rowsById.has(id) && openDialog([srcIds[0]], [id])
          }
        />
      )}
      <div
        ref={panesRef}
        className="lw-flow-host relative flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:gap-0"
        style={{ '--lw-left': split.pct }}
        data-testid="lw-panes"
      >
        <LinkFlow
          host={panesRef}
          event={linkEvent}
          links={linksById}
          blocked={Boolean(
            dialog || visibleLink || drag || app.loading || leftDocs.loading || rightDocs.loading,
          )}
        />
        <div className="lw-pane-wrap lw-pane-left">
          <LinkPane
            id="lw-left"
            focusApi={leftFocus}
            rowActions={rowActions}
            linkActions={linkActions}
            side="source"
            title={t('lw.pane.source.title')}
            rows={leftRows}
            totalInSource={leftAll.length}
            sourceValue={leftSource}
            onSourceChange={(v) => {
              setLeftSrc(v)
              setLeftQ('')
              setLeftGap('')
              resetPair()
              clearParams()
              setSelSrc(new Set())
            }}
            documents={documents}
            docState={leftSource ? leftDocs : mapState}
            query={leftQ}
            onQuery={(v) => {
              onDragEnd()
              setLeftQ(v)
            }}
            gapFilter={leftGap}
            onGapFilter={(v) => {
              onDragEnd()
              setLeftGap(v)
            }}
            selected={selSrc}
            onToggle={toggleSrc}
            onSelectOnly={clickSrc}
            onEnter={onEnter}
            onSelectAll={selectAllSrc}
            onClear={clearSrc}
            counterparts={leftCounterparts}
            onOpenLink={openLink}
            dragOn={drag?.side === 'target'}
            draggingIds={drag?.side === 'source' ? draggingSet : null}
            dropInfo={dropInfo}
            onDropRow={onDropRow}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        </div>
        <PaneDivider
          containerRef={panesRef}
          pct={split.pct}
          onChange={split.setPct}
          onReset={split.reset}
        />
        <div className="lw-pane-wrap">
          <LinkPane
            id="lw-right"
            focusApi={rightFocus}
            rowActions={rowActions}
            linkActions={linkActions}
            side="target"
            title={t('lw.pane.target.title')}
            rows={rightRows}
            totalInSource={rightAll.length}
            sourceValue={rightSource}
            onSourceChange={(v) => {
              resetPair()
              setRightSrc(v)
              clearParams()
            }}
            documents={neighbors}
            emptyPrompt={
              !leftSource ? t('lw.src.leftFirst') : !neighbors.length ? t('lw.src.noNeighbor') : ''
            }
            docState={rightSource ? rightDocs : mapState}
            query={rightQ}
            onQuery={(v) => {
              onDragEnd()
              setRightQ(v)
            }}
            gapFilter={rightGap}
            onGapFilter={(v) => {
              onDragEnd()
              setRightGap(v)
            }}
            selected={selTgt}
            onToggle={toggleTgt}
            onSelectOnly={clickTgt}
            onEnter={onEnter}
            onSelectAll={selectAllTgt}
            onClear={clearTgt}
            counterparts={rightCounterparts}
            onOpenLink={openLink}
            dragOn={drag?.side === 'source'}
            draggingIds={drag?.side === 'target' ? draggingSet : null}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            dropInfo={dropInfo}
            onDropRow={onDropRow}
          />
        </div>
      </div>

      <LinkDropDialog
        showFlow
        open={Boolean(dialog)}
        projectId={projectId}
        sourceIds={dialog?.sourceIds}
        targetIds={dialog?.targetIds}
        rowsById={rowsById}
        directions={dialog?.reverse ? reverseEdges : forwardEdges}
        preferredType={preferredType}
        preferredDirection={
          dialog?.reverse && preferredDirection
            ? preferredDirection === 'forward'
              ? 'reverse'
              : 'forward'
            : preferredDirection
        }
        onClose={() => setDialog(null)}
        onChanged={(res) => {
          refresh()
          const created = res?.created
          if (created?.length) {
            showEvent('created', created, dialog)
            // Bağlanan maddelerin işareti kalkar. İşaretsiz bir satır sürüklendiyse diğer işaretler durur.
            const done = new Set([...dialog.sourceIds, ...dialog.targetIds])
            const drop = (s) => new Set([...s].filter((id) => !done.has(id)))
            setSelSrc(drop)
            setSelTgt(drop)
            setSuggestFor(null)
          } else if (!res) setLinkEvent(null) // successful undo
        }}
      />
      <LinkDetailDialog
        open={Boolean(visibleLink)}
        projectId={projectId}
        initialField={detailField}
        canChange={mayChange(visibleLink)}
        canRemove={mayRemove(visibleLink)}
        removeBlock={blockText(visibleLink)}
        link={visibleLink ? detail : null}
        people={app.assignees || app.personnel || EMPTY}
        rowsById={rowsById}
        onClose={() => setDetail(null)}
        onRemoved={(l) => {
          refresh()
          if (!l) return
          showEvent('removed', [l])
        }}
        onUpdated={(l) => {
          setDetail((d) => (d && l && d.id === l.id ? { ...d, ...l } : d))
          refresh()
        }}
      />
    </div>
  )
}
