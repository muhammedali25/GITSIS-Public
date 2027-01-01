import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import {
  getHistoryComparison,
  getHistorySnapshot,
  getHistoryTimepoints,
  historyComparisonKind,
  revertOfficeSave,
} from '../../../services/documentHistoryService.js'
import { useSafeAuth } from '../../../hooks/useSafeAuth.js'
import { downloadBlockReason, downloadBlockText } from '../../../utils/documentOwnership.js'
import { errorText } from '../../../utils/errors.js'
import { emitNotice } from '../../../utils/notify.js'
import { Printer } from '../../common/ActionScenes.jsx'
import { runDocumentExport } from '../../templates/exportRun.js'
import { versionNumber } from '../../../utils/docRevision.js'
import { Badge, Button, Select, Tabs, tabPanelProps } from '../../ui/index.js'
import { approvalText } from '../../baselines/baselineUtils.js'
import ContextActions, { actionTarget } from '../../ui/ContextActions.jsx'
import HistoryComparison from './HistoryComparison.jsx'
import HistorySnapshot from './HistorySnapshot.jsx'
import DocumentTimeline from './DocumentTimeline.jsx'
import ParallelReader from './ParallelReader.jsx'
import { HistoryStatus } from './HistoryStatus.jsx'
import useHistoryRequest from './useHistoryRequest.js'
import useHistoryPlayback from './useHistoryPlayback.js'
import PlaybackButton from './PlaybackButton.jsx'
import { formatDateTime } from '../../../utils/format.js'

const SCRUB_DELAY = 120
const NO_POINTS = []

function versionLabel(value) {
  return value?.trim() ? versionNumber(value) : null
}

function historyHint(point, comparisonKind, snapshot, comparison, points) {
  if (comparisonKind === 'baseline') return 'docHistory.compareSaved'
  const saved = !comparisonKind && point?.kind === 'save'
  if (saved) return snapshot?.officeContent === 'text' ? 'docHistory.savedFile' : null
  // The text of a Word file comes with its own explanation. An integrity warning still comes first.
  const office = comparisonKind ? comparison?.officeContent : snapshot?.officeContent
  if (office && (point?.kind !== 'baseline' || snapshot.integrity?.ok === true)) return null
  if (comparisonKind === 'at' || point?.kind === 'day') return 'docHistory.reconstructed'
  if (point?.kind === 'baseline') {
    if (!snapshot) return null
    if (snapshot.integrity?.ok === true) return 'docHistory.frozen'
    return snapshot.integrity?.ok === false ? 'docHistory.integrityFailed' : 'docHistory.unverified'
  }
  return points.some((p) => p.kind === 'baseline')
    ? 'docHistory.liveWithSaved'
    : 'docHistory.noOutline'
}

// U12: zaman noktaları kullanıcının yerel saatinde gösterilir (formatDateTime, saat dilimi verilmeden).
function pointLabel(point, t) {
  if (!point || point.kind === 'live') return t('docHistory.current')
  const date = formatDateTime(point.at)
  if (point.kind === 'day') return t('docHistory.day', { date })
  if (point.kind === 'save')
    return point.actor
      ? t('docHistory.save', { date, name: point.actor })
      : t('docHistory.saveUnnamed', { date })
  const name = versionLabel(point.versionLabel)
  return name ? t('docHistory.baseline', { name, date }) : t('docHistory.unnamedSnapshot', { date })
}

/** Yürürlükteki sürümün PDF'i. Yeni taslak açıkken de okuyana verilir. */
function VersionPdf({ projectId, docId, doc, baselineId }) {
  const { t } = useLang()
  const auth = useSafeAuth()
  const [busy, setBusy] = useState(false)
  // Doküman bilinmiyorsa karar sunucudadır, nedeni yanıtta gelir.
  const blocked = doc
    ? downloadBlockText(
        t,
        downloadBlockReason({ ...doc, status: 'approved' }, projectId, auth, 'pdf'),
      )
    : ''
  async function run() {
    setBusy(true)
    await runDocumentExport({ projectId, documentId: docId, format: 'pdf', baselineId }, t)
    setBusy(false)
  }
  return (
    <Button
      size="sm"
      onClick={run}
      disabled={busy || Boolean(blocked)}
      title={blocked || undefined}
      data-testid="history-pdf"
    >
      <Printer key={busy ? 'run' : 'idle'} play={busy} size={15} />
      {t('docHistory.pdf')}
    </Button>
  )
}

const REVERT_CODES = [
  'EURO_SAVE_NOT_FOUND',
  'EURO_SOURCE_CHANGED',
  'EURO_DRAFT_EXISTS',
  'SAVE_CLASSIFICATION',
  'CHANGE_REQUEST_CHOICE',
  'NO_CHANGE',
  'CHANGE_NOTE_REQUIRED',
]

/** Dosyayı seçili kayda döndürür. Gerekçe gerekiyorsa pencereyi apiClient açar. */
function SaveRevert({ projectId, docId, point, newestId, onDone }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function run() {
    setBusy(true)
    setError(null)
    try {
      await revertOfficeSave(projectId, docId, { saveId: point.saveId, expectedSaveId: newestId })
      emitNotice('docHistory.officeReverted', 'success', { date: formatDateTime(point.at) })
      onDone()
    } catch (e) {
      if (!e?.cancelled)
        setError(
          REVERT_CODES.includes(e?.code)
            ? t(`docHistory.revert.${e.code}`)
            : errorText(e, t, t('docHistory.revertError')),
        )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button size="sm" onClick={run} disabled={busy} data-testid="history-revert">
        {t(busy ? 'docHistory.reverting' : 'docHistory.revert')}
      </Button>
      {error && (
        <p role="alert" className="basis-full text-sm text-ui-err">
          {error}
        </p>
      )}
    </>
  )
}

/**
 * `initialRef`: bu sürümle açılır. `doc`: indirme ve dönüş hakkı için dokümanın kendisi.
 * `onReverted`: dosya eski bir kayda döndükten sonra dokümanı yeniler.
 */
export default function DocumentHistory({
  documentLabel,
  projectId,
  docId,
  doc = null,
  initialRef = null,
  onReverted,
  onReturnLive,
  compareInitially = false,
  onTabChange,
  currentVersion,
  onCompare,
  onShowBaselines,
}) {
  const { t } = useLang()
  const headingId = useId()
  const tabsId = useId()
  const [tab, setTab] = useState(compareInitially || initialRef ? 'versions' : 'events')
  const timelineId = useId()
  const marksId = useId()
  const helpId = useId()
  const comparisonHelpId = useId()
  const heading = useRef(null)
  const { currentUser } = useSafeAuth()
  const [selectedRef, setSelectedRef] = useState(initialRef || 'live')
  const [direction, setDirection] = useState(null)
  const [fromRef, setFromRef] = useState(compareInitially && !initialRef ? null : '')
  // Sayfa açıkken adres başka bir sürümü gösterirse o sürüm seçilir.
  const shownRef = useRef(initialRef)
  useEffect(() => {
    if (!initialRef || shownRef.current === initialRef) return
    shownRef.current = initialRef
    setTab('versions')
    setSelectedRef(initialRef)
    setFromRef('')
  }, [initialRef])
  const loadPoints = useCallback(
    (_offset, signal) => getHistoryTimepoints(projectId, docId, signal),
    [projectId, docId],
  )
  const timepoints = useHistoryRequest(tab === 'versions' ? loadPoints : null)
  const rawPoints = timepoints.data?.points || NO_POINTS
  const points = useMemo(() => {
    if (!compareInitially) return rawPoints
    // A daily checkpoint or a file save isn't a new document version. Show the current version only once.
    const versions = new Map()
    for (const p of rawPoints) {
      if (p.kind === 'day' || p.kind === 'save') continue
      const label = versionLabel(p.kind === 'live' ? currentVersion : p.versionLabel)
      versions.set(label ? 'version:' + label : 'ref:' + p.ref, { ...p, versionLabel: label })
    }
    return [...versions.values()]
  }, [rawPoints, compareInitially, currentVersion])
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
        ? async (offset, signal) => {
            const data = await getHistorySnapshot(projectId, docId, point, { offset, signal })
            if (
              (data?.documentId != null && data.documentId !== docId) ||
              (point.kind === 'baseline' &&
                (data?.id !== point.baselineId ||
                  !Array.isArray(data?.outline) ||
                  data.reconstructed === true))
            ) {
              throw new Error('Invalid document snapshot')
            }
            return data
          }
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
  const select = useCallback(
    (nextPoint) => {
      const nextIndex = points.indexOf(nextPoint)
      if (nextIndex !== index)
        setDirection({ ref: nextPoint.ref, travel: nextIndex < index ? 'past' : 'future' })
      setSelectedRef(nextPoint.ref)
    },
    [points, index],
  )
  const recorded = useMemo(
    () =>
      points.filter((p) => p.kind !== 'live').sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    [points],
  )
  const playback = useHistoryPlayback({
    recorded: from ? NO_POINTS : recorded,
    current: point,
    ready: !!snapshot.data && !snapshot.loading,
    error: snapshot.error,
    select,
  })

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (from) setDirection(null)
  }, [from])

  const newestSave = rawPoints.findLast((p) => p.kind === 'save')
  const canRevert =
    point?.kind === 'save' &&
    point.saveId !== newestSave?.saveId &&
    Boolean(currentUser?.id) &&
    doc?.ownerId === currentUser.id
  const approval = snapshot.data?.approval ?? point?.approval
  // Onay bilgisi görüntüyle gelir. "İmzacı yok" onay bilgisi okunmadan yazılmaz.
  const signature =
    point?.kind === 'baseline' &&
    (point.signatureStatus !== 'unsigned' || snapshot.data) &&
    point.signatureStatus
  const afterRevert = () => {
    setSelectedRef('live')
    timepoints.retry()
    onReverted?.()
  }
  const label = (p) =>
    compareInitially && p?.kind === 'live' && p.versionLabel
      ? t('docHistory.liveVersion', { name: p.versionLabel })
      : pointLabel(p, t)
  // Sunucunun teknik sınırlama metni yerine sade açıklama gösterilir (U12).
  const hint = historyHint(point, comparisonKind, snapshot.data, comparison.data, points)
  const compatible = (candidate) => historyComparisonKind(candidate, point) != null
  const previous = points.slice(0, index).findLast(compatible)
  const next = points.slice(index + 1).find(compatible)
  const swap = () => {
    setFromRef(point.ref)
    setSelectedRef(from.ref)
  }
  const toggleCompare = () => {
    playback.stop()
    if (from) {
      setFromRef('')
      return
    }
    const nearest = previous || next
    setFromRef(nearest?.ref ?? '')
    if (nearest) onCompare?.()
  }

  return (
    <section
      aria-label={tab === 'events' ? t('docHistory.open') : undefined}
      aria-labelledby={tab === 'versions' ? headingId : undefined}
      data-gs-history-scroll=""
      className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-ui-bg text-ui-text"
      data-testid="document-history"
    >
      <div className="mx-auto max-w-screen-xl px-3 pt-3 sm:px-4">
        <Tabs
          idPrefix={tabsId}
          ariaLabel={t('docHistory.views')}
          testIdPrefix="document-history-tab-"
          value={tab}
          onChange={(nextTab) => {
            playback.stop()
            setTab(nextTab)
            onTabChange?.(nextTab)
          }}
          tabs={[
            { key: 'events', label: t('docHistory.timeline') },
            { key: 'versions', label: t('docHistory.versions') },
          ]}
        />
      </div>
      {tab === 'events' && (
        <div
          {...tabPanelProps(tabsId, 'events')}
          className="mx-auto max-w-screen-xl space-y-3 p-3 sm:p-4"
        >
          {/* Adı seçili sekme yazar; başlık odak ve ekran okuyucu içindir. */}
          <div className="relative flex flex-wrap items-center gap-2">
            <h2 ref={heading} tabIndex={-1} className="sr-only">
              {t('docHistory.timeline')}
            </h2>
            <Badge tone="neutral">{t('docHistory.readOnly')}</Badge>
            <span className="text-xs text-ui-text-2">{t('docHistory.savedEvents')}</span>
            <Button size="sm" onClick={onReturnLive} className="ml-auto">
              {t('docHistory.returnLive')}
            </Button>
          </div>
          <DocumentTimeline
            projectId={projectId}
            docId={docId}
            doc={doc}
            documentLabel={documentLabel}
          />
        </div>
      )}
      <div
        {...tabPanelProps(tabsId, 'versions')}
        hidden={tab !== 'versions'}
        className={`mx-auto ${from ? '' : 'max-w-screen-xl'} space-y-3 p-3 sm:p-4`}
      >
        <div
          {...actionTarget}
          className="min-w-0 space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3 sm:p-4"
        >
          <div className="relative flex flex-wrap items-center gap-2">
            <h2
              ref={tab === 'versions' ? heading : null}
              id={headingId}
              tabIndex={-1}
              className={compareInitially ? 'ui-focus text-base font-bold' : 'sr-only'}
            >
              {t(compareInitially ? 'docHistory.sideBySide' : 'docHistory.versions')}
            </h2>
            <Badge tone="neutral">{t('docHistory.readOnly')}</Badge>
            {point && (
              <ContextActions
                key={point.ref}
                label={label(point)}
                items={[
                  from &&
                    !noPrevious && {
                      key: 'single',
                      label: t('spec.s.viewSingleVersion'),
                      onSelect: () => setFromRef(''),
                    },
                  {
                    key: 'previous',
                    label: t('spec.s.compareWithPreviousVersion'),
                    disabled: !previous,
                    reason: previous ? undefined : t('docHistory.noPrevious'),
                    onSelect: () => {
                      setFromRef(previous.ref)
                      onCompare?.()
                    },
                  },
                  next && {
                    key: 'start',
                    label: t('spec.s.useAsComparisonStart'),
                    onSelect: () => {
                      setFromRef(point.ref)
                      setSelectedRef(next.ref)
                      onCompare?.()
                    },
                  },
                  comparisonKind && { key: 'swap', label: t('docHistory.swap'), onSelect: swap },
                  {
                    key: 'baselines',
                    label: t('docPage.history.showBaselines'),
                    onSelect: onShowBaselines,
                  },
                  { key: 'live', label: t('docHistory.returnLive'), onSelect: onReturnLive },
                ]}
              />
            )}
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
          {timepoints.data && !points.length && (
            <p role="status" className="text-sm text-ui-text-2">
              {t('docHistory.noPoints')}
            </p>
          )}
          {noPrevious && (
            <div role="status" className="flex flex-col items-center gap-1 py-8 text-center">
              <strong className="text-base">
                {firstVersion ? t('docHistory.firstVersion') : label(point)}
              </strong>
              <span className="text-sm text-ui-text-2">{t('docHistory.noPrevious')}</span>
            </div>
          )}
          {point && !noPrevious && (
            <>
              <div className={from ? 'sr-only focus-within:not-sr-only' : 'min-w-0 space-y-1.5'}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
                  {points.length > 1 && (
                    <label className="text-sm font-semibold" htmlFor={timelineId}>
                      {t('docHistory.point')}
                    </label>
                  )}
                  <span aria-live="polite" className="text-sm tabular-nums text-ui-accent-soft-fg">
                    {label(point)}
                  </span>
                  {point.kind === 'day' && (
                    <span className="text-xs text-ui-text-3">
                      {t('docHistory.dayChanges', { changes: point.changes, items: point.items })}
                    </span>
                  )}
                  {point.kind === 'baseline' && (approval || signature) && (
                    <span className="text-xs text-ui-text-3">
                      {approval ? approvalText(approval, t) : t(`bl.sig.status.${signature}`)}
                    </span>
                  )}
                  {!from && point.inForce && (
                    <VersionPdf
                      key={point.ref}
                      projectId={projectId}
                      docId={docId}
                      doc={doc}
                      baselineId={point.baselineId}
                    />
                  )}
                  {!from && canRevert && (
                    <SaveRevert
                      key={point.ref}
                      projectId={projectId}
                      docId={docId}
                      point={point}
                      newestId={newestSave.saveId}
                      onDone={afterRevert}
                    />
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
                      aria-describedby={hint ? helpId : undefined}
                      onChange={(e) => {
                        playback.stop()
                        select(points[e.target.valueAsNumber])
                      }}
                    />
                    {points.length <= 32 && (
                      <datalist id={marksId}>
                        {points.map((p, i) => (
                          <option value={i} key={p.ref} />
                        ))}
                      </datalist>
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs text-ui-text-3">
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {formatDateTime(points[0].at)}
                      </span>
                      <PlaybackButton playback={playback} />
                      <span className="min-w-0 text-right">{t('docHistory.current')}</span>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-ui-text-3">{t('docHistory.onlyLive')}</p>
                )}
              </div>
              {hint && (
                <p
                  id={helpId}
                  role="status"
                  className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-sm text-ui-text-2"
                >
                  {t(hint)}
                </p>
              )}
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
                        onClick={swap}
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
        {point && !comparisonKind && !noPrevious && snapshot.data?.integrity?.ok !== false && (
          <HistorySnapshot
            key={point.ref}
            projectId={projectId}
            docId={docId}
            point={point}
            canRevert={canRevert}
            direction={direction?.ref === point.ref && !from ? direction.travel : null}
            state={snapshot}
          />
        )}
        {comparisonKind && comparison.data?.officeContent && (
          <p role="status" className="text-sm text-ui-text-2">
            {t(`bl.office.diff.${comparison.data.officeContent}`)}
          </p>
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
                  projectId={projectId}
                  state={comparison}
                  kind={comparisonKind}
                  fromLabel={label(from)}
                  toLabel={label(point)}
                />
              </details>
            </>
          ) : (
            <HistoryComparison
              projectId={projectId}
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
