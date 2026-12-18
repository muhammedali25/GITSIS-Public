import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import {
  getHistoryComparison,
  getHistorySnapshot,
  getHistoryTimepoints,
  historyComparisonKind,
} from '../../../services/documentHistoryService.js'
import { versionNumber } from '../../../utils/docRevision.js'
import { Badge, Button, Select } from '../../ui/index.js'
import HistoryComparison from './HistoryComparison.jsx'
import HistorySnapshot from './HistorySnapshot.jsx'
import ParallelReader from './ParallelReader.jsx'
import { HistoryStatus } from './HistoryStatus.jsx'
import useHistoryRequest from './useHistoryRequest.js'
import { formatDateTime } from '../../../utils/format.js'

const SCRUB_DELAY = 120
const NO_POINTS = []

// U12: zaman noktaları kullanıcının yerel saatinde gösterilir (formatDateTime, saat dilimi verilmeden).
function pointLabel(point, t) {
  if (!point || point.kind === 'live') return t('docHistory.current')
  const date = formatDateTime(point.at)
  if (point.kind === 'day') return t('docHistory.day', { date })
  const name = versionNumber(point.versionLabel || (point.number ? '1.' + (point.number - 1) : null))
  return t('docHistory.baseline', { name, date })
}

export default function DocumentHistory({
  projectId,
  docId,
  onReturnLive,
  compareInitially = false,
  currentVersion,
  onCompare,
}) {
  const { t } = useLang()
  const headingId = useId()
  const timelineId = useId()
  const marksId = useId()
  const helpId = useId()
  const comparisonHelpId = useId()
  const heading = useRef(null)
  const [selectedRef, setSelectedRef] = useState('live')
  const [fromRef, setFromRef] = useState(compareInitially ? null : '')
  const loadPoints = useCallback(
    (_offset, signal) => getHistoryTimepoints(projectId, docId, signal),
    [projectId, docId],
  )
  const timepoints = useHistoryRequest(loadPoints)
  const rawPoints = timepoints.data?.points || NO_POINTS
  const points = useMemo(() => {
    if (!compareInitially) return rawPoints
    // A daily checkpoint isn't a new document version. Show the current version only once.
    const versions = new Map()
    for(const p of rawPoints) {
      if (p.kind === 'day') continue
      const label = versionNumber(p.kind === 'live' ? currentVersion : p.versionLabel || (p.number ? '1.' + (p.number - 1) : null))
      versions.set(label,{...p,versionLabel:label})
    }
    return [...versions.values()]
  },[rawPoints,compareInitially,currentVersion])
  const firstVersion = compareInitially && points.length === 1 && points[0].versionLabel === '1.0'
  const noPrevious = compareInitially && points.length === 1
  const point = points.find((p) => p.ref === selectedRef) || points.at(-1)
  const index = points.indexOf(point)
  const from =
    fromRef === null
      ? points.findLast((p) => p.kind === 'baseline') || points.at(-2)
      : points.find((p) => p.ref === fromRef)
  const comparisonKind = historyComparisonKind(from, point)
  const comparisonProblem =
    from && !comparisonKind
      ? from.ref === point.ref
        ? 'docHistory.samePoints'
        : 'docHistory.mixedPoints'
      : null

  const snapshotRequest = useMemo(
    () =>
      point && !comparisonKind && !noPrevious
        ? (offset, signal) => getHistorySnapshot(projectId, docId, point, { offset, signal })
        : null,
    [projectId, docId, point, comparisonKind, noPrevious],
  )
  const comparisonRequest = useMemo(
    () =>
      comparisonKind
        ? (offset, signal) =>
            getHistoryComparison(projectId, docId, from, point, {
              offset,
              signal,
              parallelOffset: offset === 0 ? 0 : undefined,
            })
        : null,
    [projectId, docId, from, point, comparisonKind],
  )
  const snapshot = useHistoryRequest(snapshotRequest, { rows: 'nodes', delay: SCRUB_DELAY })
  const comparison = useHistoryRequest(comparisonRequest, { rows: 'changes', delay: SCRUB_DELAY })

  useEffect(() => {
    heading.current?.focus()
  }, [])

  const label = (p) => compareInitially && p?.kind === 'live' ? t('docHistory.liveVersion',{name:p.versionLabel}) : pointLabel(p, t)
  // Sunucunun teknik sınırlama metni yerine sade açıklama gösterilir (U12).
  const limitation =
    comparisonKind === 'baseline' || point?.kind === 'baseline'
      ? t('docHistory.frozen')
      : t('docHistory.reconstructed')
  const toggleCompare = () => {
    if (from) {
      setFromRef('')
      return
    }
    const compatible = (candidate) => historyComparisonKind(candidate, point) != null
    const nearest =
      points.slice(0, index).findLast(compatible) || points.slice(index + 1).find(compatible)
    setFromRef(nearest?.ref ?? '')
    if (nearest) onCompare?.()
  }

  return (
    <section
      aria-labelledby={headingId}
      className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-ui-bg text-ui-text"
      data-testid="document-history"
    >
      <div className={`mx-auto ${from ? '' : 'max-w-screen-xl'} space-y-3 p-3 sm:p-4`}>
        <div className="min-w-0 space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 ref={heading} id={headingId} tabIndex={-1} className="ui-focus text-base font-bold">
              {t(compareInitially ? 'docHistory.sideBySide' : 'docHistory.open')}
            </h2>
            <Badge tone="neutral">{t('docHistory.readOnly')}</Badge>
            <Button
              size="sm"
              onClick={onReturnLive}
              className="ml-auto motion-reduce:transition-none"
            >
              {t('docHistory.returnLive')}
            </Button>
          </div>
          <HistoryStatus
            state={timepoints}
            loadingKey="docHistory.loadingPoints"
            errorKey="docHistory.pointsError"
          />
          {noPrevious && <div role="status" className="flex flex-col items-center gap-1 py-8 text-center"><strong className="text-base">{firstVersion ? t("docHistory.firstVersion") : label(point)}</strong><span className="text-sm text-ui-text-2">{t("docHistory.noPrevious")}</span></div>}
          {point && !noPrevious && (
            <>
              <div className={from ? 'sr-only focus-within:not-sr-only' : 'min-w-0 space-y-1.5'}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
                  {points.length > 1 && (
                    <label className="text-sm font-semibold" htmlFor={timelineId}>
                      {t('docHistory.point')}
                    </label>
                  )}
                  <span className="text-sm text-ui-accent-soft-fg">{label(point)}</span>
                  {point.kind === 'day' && (
                    <span className="text-xs text-ui-text-3">
                      {t('docHistory.dayChanges', { changes: point.changes, items: point.items })}
                    </span>
                  )}
                  {point.kind === 'baseline' && point.signatureStatus && (
                    <span className="text-xs text-ui-text-3">
                      {t(`bl.sig.status.${point.signatureStatus}`)}
                    </span>
                  )}
                </div>
                {points.length > 1 ? (
                  <>
                    <input
                      type="range"
                      id={timelineId}
                      className="ui-focus block h-6 w-full cursor-pointer accent-ui-accent"
                      min={0}
                      max={points.length - 1}
                      step={1}
                      value={index}
                      list={points.length <= 32 ? marksId : undefined}
                      aria-valuetext={label(point)}
                      aria-describedby={helpId}
                      onChange={(e) => setSelectedRef(points[e.target.valueAsNumber].ref)}
                    />
                    {points.length <= 32 && (
                      <datalist id={marksId}>
                        {points.map((p, i) => (
                          <option value={i} key={p.ref} />
                        ))}
                      </datalist>
                    )}
                    <div className="flex justify-between gap-2 text-xs text-ui-text-3">
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {formatDateTime(points[0].at)}
                      </span>
                      <span className="shrink-0">{t('docHistory.current')}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-ui-text-3">{t('docHistory.onlyLive')}</p>
                )}
              </div>
              <p
                id={helpId}
                className="rounded-md border border-ui-line bg-ui-surface-2 px-2 py-1.5 text-xs text-ui-text-2"
              >
                {limitation}
              </p>
              {points.length > 1 && (
                <div className="flex flex-wrap items-end gap-2">
                  <Button
                    onClick={toggleCompare}
                    aria-pressed={Boolean(from)}
                    className="motion-reduce:transition-none"
                  >
                    {t('docHistory.compare')}
                  </Button>
                  {from && (
                    <label className="min-w-0 flex-1 basis-56 space-y-1 text-xs font-semibold text-ui-text-2">
                      <span>{t('docHistory.compareFrom')}</span>
                      <Select
                        value={from.ref}
                        onChange={(e) => setFromRef(e.target.value)}
                        aria-describedby={comparisonProblem ? comparisonHelpId : undefined}
                      >
                        {points.map((p) => (
                          <option value={p.ref} key={p.ref}>
                            {label(p)}
                          </option>
                        ))}
                      </Select>
                    </label>
                  )}
                  {from && (
                    <>
                      <Button
                        size="sm"
                        title={t('docHistory.swap')}
                        aria-label={t('docHistory.swap')}
                        onClick={() => {
                          setFromRef(point.ref)
                          setSelectedRef(from.ref)
                        }}
                      >
                        ⇄
                      </Button>
                      <label className="min-w-0 flex-1 basis-56 space-y-1 text-xs font-semibold text-ui-text-2">
                        <span>{t('docHistory.ending')}</span>
                        <Select value={point.ref} onChange={(e) => setSelectedRef(e.target.value)}>
                          {points.map((p) => (
                            <option value={p.ref} key={p.ref}>
                              {label(p)}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </>
                  )}
                </div>
              )}
              {comparisonProblem && (
                <p id={comparisonHelpId} role="status" className="text-sm text-ui-text-2">
                  {t(comparisonProblem)}
                </p>
              )}
            </>
          )}
        </div>
        {point && !comparisonKind && !noPrevious && (
          <HistorySnapshot
            key={point.ref}
            projectId={projectId}
            docId={docId}
            point={point}
            state={snapshot}
          />
        )}
        {comparisonKind &&
          (comparison.data?.parallel ? (
            <>
              {(comparison.data.from?.partial || comparison.data.to?.partial) && (
                <p className="text-sm text-ui-warn">{t('bl.cmp.partialHint')}</p>
              )}
              <ParallelReader
                key={from.ref + '|' + point.ref}
                first={comparison.data.parallel}
                projectId={projectId}
                docId={docId}
                from={from}
                to={point}
                leftLabel={label(from)}
                rightLabel={label(point)}
              />
              <details className="rounded-lg border border-ui-line bg-ui-surface p-3">
                <summary className="ui-focus cursor-pointer text-sm font-semibold">
                  {t('docHistory.detail')} ({comparison.data.total})
                </summary>
                <HistoryComparison
                  state={comparison}
                  kind={comparisonKind}
                  fromLabel={label(from)}
                  toLabel={label(point)}
                />
              </details>
            </>
          ) : (
            <HistoryComparison
              state={comparison}
              kind={comparisonKind}
              fromLabel={label(from)}
              toLabel={label(point)}
            />
          ))}
      </div>
    </section>
  )
}
