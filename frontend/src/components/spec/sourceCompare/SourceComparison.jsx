import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { downloadDocument } from '../../../services/dataService.js'
import { getSourceChunk, getSourceRange } from '../../../services/sourceComparisonService.js'
import { saveBlob } from '../../../utils/download.js'
import { Button } from '../../ui/Button.jsx'
import SourceTextPane from './SourceTextPane.jsx'
import { rangeMatches, sourceChunkOffset, sourceItems } from './sourceComparisonModel.js'
import { windowTitle } from '../../../utils/uiHeading.js'
import OutcomeIcon from '../../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../../ui/useOutcomeSignal.js'

const NO_SOURCE = 'NO_SOURCE_DOCUMENT'
const EMPTY = []

function MatchingItems({ items, selectedItem, rangeResult, onPickItem, onRetryRange }) {
  const { t } = useLang()
  const heading = useId()
  const highlighted = useRef(null)
  const matchIds = useMemo(() => new Set(rangeResult?.ids), [rangeResult?.ids])
  const primaryId = rangeResult ? rangeResult.ids?.[0] : selectedItem?.id
  useEffect(() => {
    highlighted.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
  }, [primaryId])

  return (
    <section
      aria-labelledby={heading}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-ui-line bg-ui-surface"
    >
      <div className="border-b border-ui-line bg-ui-surface-2 px-3 py-2.5">
        <h3 id={heading} className="text-sm font-semibold text-ui-text">
          {t('sourceCompare.items')}
        </h3>
        <div role="status" className="text-xs text-ui-text-2">
          {rangeResult?.status === 'loading' && t('sourceCompare.matching')}
          {rangeResult?.status === 'ready' &&
            (rangeResult.hasRequirement
              ? t('sourceCompare.matched', { count: rangeResult.ids.length })
              : t('sourceCompare.noRequirementMatch'))}
        </div>
        {rangeResult?.status === 'error' && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-ui-err">
              {t('sourceCompare.rangeError')}
            </p>
            <Button size="sm" onClick={onRetryRange} className="motion-reduce:transition-none">
              {t('sourceCompare.retry')}
            </Button>
          </div>
        )}
      </div>
      <div className="max-h-[45vh] min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 md:max-h-none">
        {items.length ? (
          <ul className="space-y-1.5">
            {items.map((item) => {
              const active = rangeResult ? matchIds.has(item.id) : item.id === primaryId
              const title = item.title || (!item.code ? t('sourceCompare.sourceClause') : null)
              const badge = !item.nodeId
                ? t('sourceCompare.outside')
                : !item.range
                  ? t('sourceCompare.noRange')
                  : null
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    ref={item.id === primaryId ? highlighted : null}
                    aria-pressed={active}
                    aria-label={[item.code, title, badge].filter(Boolean).join(' ')}
                    className={`ui-focus flex w-full min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-md border px-2.5 py-2 text-left text-sm [overflow-wrap:anywhere] ${
                      active
                        ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                        : 'border-ui-line text-ui-text hover:bg-ui-surface-2'
                    }`}
                    onClick={() => onPickItem(item)}
                  >
                    {item.code && (
                      <span className="min-w-0 font-mono text-xs font-semibold">{item.code}</span>
                    )}
                    {title && <span className="min-w-0">{title}</span>}
                    {badge && (
                      <span className="rounded border border-ui-line bg-ui-surface-2 px-1.5 text-xs text-ui-text-2">
                        {badge}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-ui-text-2">{t('sourceCompare.noItems')}</p>
        )}
      </div>
    </section>
  )
}

function LiveComparison({
  projectId,
  documentId,
  sourceDocumentId,
  nodes,
  selectedNodeId,
  onSelectNode,
}) {
  const { t } = useLang()
  const items = useMemo(() => sourceItems(nodes, sourceDocumentId), [nodes, sourceDocumentId])
  const itemIndex = useMemo(
    () => ({
      byId: new Map(items.map((item) => [item.id, item])),
      requirementIds: new Set(
        items.filter((item) => item.entityType === 'requirement').map((item) => item.entityId),
      ),
    }),
    [items],
  )
  const selectedItem = itemIndex.byId.get(selectedNodeId)
  const selectedStart = selectedItem?.range?.start
  const selectedEnd = selectedItem?.range?.end
  const [offset, setOffset] = useState(() => sourceChunkOffset(selectedStart))
  const [chunk, setChunk] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [retry, setRetry] = useState(0)
  const [unavailable, setUnavailable] = useState(false)
  const [rangeResult, setRangeResult] = useState(null)
  const [sharedSelection, setSharedSelection] = useState(null)
  const [downloadState, setDownloadState] = useState('idle')
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const rangeRequest = useRef(null)
  const selectionEcho = useRef(null)
  const downloadRequest = useRef(null)
  const chunkItems = useMemo(
    () => rangeMatches(chunk?.segments ?? EMPTY, itemIndex, documentId),
    [chunk, itemIndex, documentId],
  )
  const sharedItems = useMemo(() => chunkItems.filter((item) => !item.nodeId), [chunkItems])
  const displayItems = useMemo(() => [...items, ...sharedItems], [items, sharedItems])
  const comparisonSelection = sharedSelection
    ? sharedItems.find((item) => item.id === sharedSelection)
    : selectedItem
  const sourceSelection = rangeResult
    ? chunkItems.find((item) => item.id === rangeResult.ids?.[0])
    : comparisonSelection

  useLayoutEffect(() => {
    if (selectionEcho.current != null && selectionEcho.current === selectedNodeId) {
      selectionEcho.current = null
      return
    }
    selectionEcho.current = null
    rangeRequest.current?.abort()
    setRangeResult(null)
    setSharedSelection(null)
    if (selectedStart != null) setOffset(sourceChunkOffset(selectedStart))
  }, [selectedNodeId, selectedStart, selectedEnd])

  useLayoutEffect(() => {
    rangeRequest.current?.abort()
    setRangeResult(null)
    setSharedSelection(null)
  }, [itemIndex])

  useLayoutEffect(
    () => () => {
      rangeRequest.current?.abort()
      downloadRequest.current?.abort()
    },
    [],
  )

  useLayoutEffect(() => {
    if (unavailable || !sourceDocumentId) return
    const request = new AbortController()
    setLoadError(null)
    getSourceChunk(projectId, documentId, offset, request.signal)
      .then((reply) => {
        if (request.signal.aborted) return
        if (reply.documentId !== documentId || reply.source?.fileId !== sourceDocumentId) {
          setUnavailable(true)
          return
        }
        if (reply.textLength > 0 && offset >= reply.textLength) {
          setOffset(sourceChunkOffset(reply.textLength - 1))
          return
        }
        setChunk(reply)
      })
      .catch((error) => {
        if (request.signal.aborted) return
        if (error.code === NO_SOURCE || error.status === 403 || error.status === 404)
          setUnavailable(true)
        else setLoadError({ offset, retry })
      })
    return () => request.abort()
  }, [projectId, documentId, sourceDocumentId, offset, retry, unavailable])

  const pickRange = async ({ start, end }) => {
    const range = { start, end }
    rangeRequest.current?.abort()
    const request = new AbortController()
    rangeRequest.current = request
    setRangeResult({ range, status: 'loading' })
    try {
      const reply = await getSourceRange(projectId, documentId, range, request.signal)
      if (request.signal.aborted) return
      const matches =
        reply.documentId === documentId && reply.start === start && reply.end === end
          ? rangeMatches(reply.items, itemIndex, documentId).filter((item) =>
              chunkItems.some(
                (visible) =>
                  visible.id === item.id &&
                  visible.range.start === item.range.start &&
                  visible.range.end === item.range.end,
              ),
            )
          : []
      const target = matches[0]?.nodeId
      setRangeResult({
        range,
        status: 'ready',
        ids: matches.map((item) => item.id),
        hasRequirement: matches.some((item) => item.entityType === 'requirement'),
      })
      if (target && target !== selectedNodeId) {
        selectionEcho.current = target
        onSelectNode(target)
      }
    } catch (error) {
      if (request.signal.aborted) return
      if (error.code === NO_SOURCE || error.status === 403 || error.status === 404)
        setUnavailable(true)
      else setRangeResult({ range, status: 'error' })
    }
  }

  const pickItem = (item) => {
    rangeRequest.current?.abort()
    setRangeResult(null)
    setSharedSelection(item.nodeId ? null : item.id)
    if (item.range && item.range.start < chunk.textLength)
      setOffset(sourceChunkOffset(item.range.start))
    if (item.nodeId && item.nodeId !== selectedNodeId) onSelectNode(item.nodeId)
  }

  const changePage = (direction) => {
    rangeRequest.current?.abort()
    if (rangeResult?.status === 'loading') setRangeResult(null)
    setOffset(direction === 'next' ? chunk.nextOffset : sourceChunkOffset(chunk.offset - 1))
  }

  const download = async () => {
    const request = new AbortController()
    downloadRequest.current = request
    setDownloadState('loading')
    try {
      const blob = await downloadDocument(projectId, chunk.source.fileId)
      if (!request.signal.aborted) {
        saveBlob(blob, chunk.source.fileName)
        fireDownloaded()
        setDownloadState('idle')
      }
    } catch {
      if (!request.signal.aborted) setDownloadState('error')
    }
  }

  if (unavailable || !sourceDocumentId) {
    return (
      <p role="status" className="text-sm text-ui-text-2">
        {t('sourceCompare.noSource')}
      </p>
    )
  }
  const loadFailed = loadError?.offset === offset && loadError.retry === retry
  const loading = chunk?.offset !== offset && !loadFailed
  return (
    <>
      {chunk && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 text-sm font-medium text-ui-text [overflow-wrap:anywhere]">
            {chunk.source.fileName}
          </span>
          <Button
            size="sm"
            disabled={downloadState === 'loading'}
            aria-busy={downloadState === 'loading'}
            className="motion-reduce:transition-none"
            onClick={download}
          >
            <OutcomeIcon an="indir" signal={downloaded} size={14} />
            {t('sourceCompare.download')}
          </Button>
          {downloadState === 'error' && (
            <p role="alert" className="text-sm text-ui-err">
              {t('sourceCompare.downloadError')}
            </p>
          )}
        </div>
      )}
      <div className="grid min-h-0 min-w-0 flex-1 content-start gap-3 md:grid-cols-2 md:grid-rows-1 md:content-stretch">
        <SourceTextPane
          chunk={chunk}
          loading={loading}
          error={loadFailed}
          itemIndex={itemIndex}
          selectedItem={sourceSelection}
          selectedRange={rangeResult?.range}
          onPickRange={pickRange}
          onPage={changePage}
          onRetry={() => setRetry((n) => n + 1)}
        />
        {chunk && (
          <MatchingItems
            items={displayItems}
            selectedItem={comparisonSelection}
            rangeResult={rangeResult}
            onPickItem={pickItem}
            onRetryRange={() => pickRange(rangeResult.range)}
          />
        )}
      </div>
    </>
  )
}

export default function SourceComparison({ historyActive = false, onClose, ...props }) {
  const { t } = useLang()
  const heading = useId()
  const scope = JSON.stringify([props.projectId, props.documentId, props.sourceDocumentId])
  return (
    <section
      aria-labelledby={heading}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto bg-ui-bg p-3 sm:p-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={heading} className="text-base font-semibold text-ui-text">
          {windowTitle(t('sourceCompare.title'))}
        </h2>
        {onClose && (
          <Button size="sm" onClick={onClose} className="motion-reduce:transition-none">
            {t('common.close')}
          </Button>
        )}
      </header>
      {historyActive ? (
        <p role="status" className="text-sm text-ui-text-2">
          {t('sourceCompare.history')}
        </p>
      ) : (
        <LiveComparison key={scope} {...props} />
      )}
    </section>
  )
}
