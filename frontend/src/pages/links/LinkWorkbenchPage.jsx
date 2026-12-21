import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// Belge haritası belge çiftini, check-bulk ise izinli madde uçlarını belirler.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { canUnlinkLink, linkEndpoints } from '../../utils/linkPermissions.js'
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
import { flowEnds } from '../../components/links/linkFlow.js'
import {
  buildRows,
  capTargets,
  counterpartMap,
  dropStateOf,
  filterRows,
  linkEventOf,
  neighborDocuments,
  mappedDirections,
  workbenchPairs,
  parseBackParam,
  parseSource,
  WORKBENCH_GAPS,
  rowsForSource,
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
  const mayChange = (link) =>
    Boolean(link && canUnlinkLink({ model: getModel(), auth, link, endpoints }))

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
  const [target, setTarget] = useState(null)
  const leftIds = useMemo(() => new Set(leftRows.map((r) => r.id)), [leftRows])
  // Görünmeyen (süzgeçle gizlenen) seçili kaynaklar bağlamaya katılmaz.
  const srcIds = useMemo(() => [...selSrc].filter((id) => leftIds.has(id)), [selSrc, leftIds])
  const targetId = target && rightRows.some((r) => r.id === target) ? target : null
  const toggleSrc = useCallback((id, forceOn = false) => {
    setSelSrc((s) => {
      const n = new Set(s)
      if (n.has(id) && !forceOn) n.delete(id)
      else n.add(id)
      return n
    })
  }, [])
  const selectOnlySrc = useCallback((id) => setSelSrc(new Set([id])), [])
  const selectAllSrc = useCallback((ids) => setSelSrc(new Set(ids)), [])
  const clearSrc = useCallback(() => setSelSrc(new Set()), [])
  const selectTarget = useCallback((id) => setTarget((cur) => (cur === id ? null : id)), [])
  const targetSel = useMemo(() => new Set(targetId ? [targetId] : []), [targetId])

  const [drag, setDrag] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailField, setDetailField] = useState(null)
  const visibleLink = detail && linksById.get(detail.id)
  const [linkEvent, setLinkEvent] = useState(null)
  const dragToken = useRef(0)
  const onDragEnd = useCallback(() => {
    dragToken.current += 1
    setDrag(null)
  }, [])
  const resetPair = useCallback(() => {
    onDragEnd()
    setTarget(null)
    setRightSrc('')
    setRightQ('')
    setRightGap('')
    setDialog(null)
    setDetail(null)
    setLinkEvent(null)
  }, [onDragEnd])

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
  const leftCounterparts = useMemo(
    () => counterpartMap(links, targetId ? [targetId] : []),
    [links, targetId],
  )
  const rightCounterparts = useMemo(() => counterpartMap(links, srcIds), [links, srcIds])

  // --- Sürükleme ---------------------------------------------------------------------------------------
  const onDragStart = useCallback(
    (e, row, side) => {
      const fromLeft = side === 'source'
      const targets = fromLeft ? rightRows : leftRows
      if (!targets.length) {
        e.preventDefault()
        return
      }
      const ids = fromLeft && srcIds.includes(row.id) ? srcIds : [row.id]
      if (fromLeft && !srcIds.includes(row.id)) selectOnlySrc(row.id)
      if (!fromLeft) setTarget(row.id)
      const token = ++dragToken.current
      try {
        e.dataTransfer.effectAllowed = 'link'
        e.dataTransfer.setData('text/plain', ids.join(','))
        if (ids.length > 1 && e.dataTransfer.setDragImage) {
          const ghost = document.createElement('div')
          ghost.textContent = t('lw.drag.ghost', { n: ids.length })
          ghost.style.cssText =
            'position:fixed;top:-100px;left:-100px;padding:4px 10px;border-radius:6px;background:#1d4ed8;color:#fff;font:600 12px sans-serif'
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
    [srcIds, leftRows, rightRows, selectOnlySrc, projectId, t, forwardEdges, reverseEdges],
  )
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
  const openDialog = useCallback((sourceIds, tid, reverse = false) => {
    if (sourceIds.length && tid) setDialog({ sourceIds, targetId: tid, reverse })
  }, [])
  const onDropRow = useCallback(
    (e, row, side) => {
      if (!drag || drag.side === side || drag.token !== dragToken.current) return
      onDragEnd()
      const reverse = side === 'source'
      if (reverse) selectOnlySrc(row.id)
      else setTarget(row.id)
      openDialog(drag.ids, row.id, reverse)
    },
    [drag, onDragEnd, selectOnlySrc, openDialog],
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
        event.pairs = ends.map(([from, to]) => ({
          from,
          to,
          fromLeft: pair.reverse ? from === pair.targetId : to === pair.targetId,
        }))
      }
      setLinkEvent(event)
    },
    [rowsById],
  )
  const bind = () => openDialog(srcIds, targetId)

  useEffect(() => {
    if (srcIds.length !== selSrc.size) setSelSrc(new Set(srcIds))
    if (target && !targetId) setTarget(null)
  }, [srcIds, selSrc.size, target, targetId])

  useEffect(() => {
    if (drag && drag.ids.some((id) => !rowsById.has(id))) onDragEnd()
    if (dialog && [dialog.targetId, ...dialog.sourceIds].some((id) => !rowsById.has(id))) {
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
    const ids = source && !selSrc.has(row.id) ? [row.id] : srcIds
    const tid = source ? targetId : row.id
    const choose = () => {
      if (source) {
        if (!selSrc.has(row.id)) selectOnlySrc(row.id)
      } else setTarget(row.id)
    }
    const only = connections?.length === 1 && connections[0]
    return [
      { key: 'select', label: source ? labels.source : labels.target, onSelect: choose },
      {
        key: 'preview',
        label: labels.previewLinks + (ids.length > 1 ? ` (${ids.length})` : ''),
        disabled: !ids.length || !tid,
        reason: !ids.length ? t('lw.bar.needSource') : !tid ? t('lw.bar.needTarget') : undefined,
        onSelect: () => {
          choose()
          openDialog(ids, tid)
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
    const otherPane = side === 'source' ? rightFocus : leftFocus
    const change = mayChange(link)
    return {
      label: [rowsById.get(link.fromId).code, rowsById.get(link.toId).code].join(' → '),
      items: [
        { key: 'detail', label: labels.detail, onSelect: () => openLink(c) },
        other && {
          key: 'other',
          label: labels.other + ' · ' + other.code,
          onSelect: () => otherPane.current?.focusRow(other.id),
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
        change && {
          key: 'unlink',
          label: labels.unlink,
          separatorBefore: true,
          danger: true,
          onSelect: () => openLink(c, 'remove'),
        },
      ],
    }
  }
  const targetRow = targetId ? rowsById.get(targetId) : null
  const ready = srcIds.length > 0 && Boolean(targetId)
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="link-workbench">
      <div className="gx-page-bar mx-3 my-2 justify-between">
        <div className="min-w-0">
          <HeadingHelp title={t('lw.title')} help={t('lw.sub')}>
            <h1 className="text-base font-bold leading-tight tracking-tight text-ui-text">
              {t('lw.title')}
            </h1>
          </HeadingHelp>
        </div>
        <div className="flex flex-wrap items-center gap-2" data-testid="lw-bar">
          <span className="text-xs text-ui-text-2" role="status" data-testid="lw-summary">
            {ready
              ? t('lw.bar.ready', { n: srcIds.length, target: targetRow?.code || '' })
              : srcIds.length === 0
                ? t('lw.bar.needSource')
                : t('lw.bar.needTarget')}
          </span>
          <Button variant="primary" disabled={!ready} onClick={bind} data-testid="lw-bind">
            {t('lw.bar.bind')}
          </Button>
        </div>
      </div>
      <div
        role="status"
        aria-live="polite"
        className="mx-4 mb-2 min-h-[1.25rem] text-xs text-ui-text-2"
        data-testid="lw-drag-hint"
      >
        {drag
          ? drag.status === 'loading'
            ? t('lw.drag.loading')
            : drag.status === 'error'
              ? t('lw.drag.error')
              : drag.truncated
                ? t('lw.drag.truncated')
                : t('lw.drag.ready', { n: drag.ids.length })
          : t('lw.hint')}
      </div>

      {srcIds.length === 1 && rightDocs.ids && forwardEdges.size > 0 && !drag && (
        <LinkSuggestions
          key={JSON.stringify([projectId, srcIds[0], rightSource])}
          projectId={projectId}
          sourceId={srcIds[0]}
          sourceCode={rowsById.get(srcIds[0])?.code || ''}
          rightSource={rightSource}
          rightLabel={neighbors.find((d) => 'doc:' + d.id === rightSource)?.code}
          directions={forwardEdges}
          visibleRows={rightRows}
          refreshKey={links
            .filter((l) => l.fromId === srcIds[0] || l.toId === srcIds[0])
            .map((l) => l.id)
            .join(',')}
          onBind={(id) => rightDocs.ids.has(id) && rowsById.has(id) && openDialog([srcIds[0]], id)}
        />
      )}
      {linkEvent && (
        <div className="mx-4 mb-2" data-testid="lw-event">
          <LinkEventLine event={linkEvent} />
        </div>
      )}
      {prefilled && (
        <div
          className="mx-4 mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
          data-testid={gapParam ? 'lw-gap-strip' : undefined}
        >
          {gapParam && (
            <span className="font-semibold text-ui-warn" data-testid="lw-gap">
              {t('ec.lw.gap', { gap: t(`ec.gap.${gapParam}`) })}
            </span>
          )}
          <span role="status" className="text-ui-info" data-testid="lw-prefill">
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
        </div>
      )}
      {sourceParam &&
        ((!sourceKind && loaded) || ['missing', 'unplaced'].includes(prefill?.status)) && (
          <p
            role="status"
            className="mx-4 mb-2 text-xs text-ui-warn"
            data-testid="lw-prefill-missing"
          >
            {t(prefill?.status === 'unplaced' ? 'lw.src.noPlacement' : 'lmp.lw.sourceMissing')}
          </p>
        )}
      {preload?.status === 'done' && (
        <p role="status" className="mx-4 mb-2 text-xs text-ui-info" data-testid="lw-preload">
          {t('lw.preload.done', { left: preload.left, right: preload.right })}
        </p>
      )}
      {preload?.status === 'missing' && (
        <p
          role="status"
          className="mx-4 mb-2 text-xs text-ui-warn"
          data-testid="lw-preload-missing"
        >
          {t('lw.preload.missing')}
        </p>
      )}
      <div
        ref={panesRef}
        className="lw-flow-host relative flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 lg:flex-row lg:gap-0"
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
            onSelectOnly={selectOnlySrc}
            onSelectAll={selectAllSrc}
            onClear={clearSrc}
            counterparts={leftCounterparts}
            onOpenLink={openLink}
            dragOn={drag?.side === 'target'}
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
            selected={targetSel}
            onToggle={selectTarget}
            onSelectOnly={selectTarget}
            onSelectAll={() => {}}
            onClear={() => setTarget(null)}
            counterparts={rightCounterparts}
            onOpenLink={openLink}
            dragOn={drag?.side === 'source'}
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
        targetId={dialog?.targetId}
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
          if (created?.length) showEvent('created', created, dialog)
          else if (!res) setLinkEvent(null) // successful undo
        }}
      />
      <LinkDetailDialog
        open={Boolean(visibleLink)}
        projectId={projectId}
        initialField={detailField}
        canChange={mayChange(visibleLink)}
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
