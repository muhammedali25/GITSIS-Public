import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { getDocumentMap } from '../../services/documentMapService.js'
import { mapPreviewLabels } from '../../i18n/mapPreview50Keys.js'
import { IconChevron } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { focusCard, mapSearch, takePreviewReturn } from '../docmap/mapArrival.js'
import TimelineMap from './map-preview/TimelineMap.jsx'
import { previewModel, signatures, STATUS_KEYS } from './map-preview/previewModel.js'

const EMPTY = new Set()

function RoutedPreview(props) {
  const location = useLocation()
  return <ScopedPreview {...props} location={location} />
}

function ScopedPreview({
  projectId,
  accessKey,
  previewKey,
  location,
  scope,
  from,
  to,
  overviewData,
  requiresOverview,
  onNavigate,
  onSelectDocument,
}) {
  const { t, lang } = useLang()
  const labels = mapPreviewLabels[lang] || mapPreviewLabels.tr
  const [result, setResult] = useState({ status: 'loading' })
  const [revision, setRevision] = useState(0)
  const [changed, setChanged] = useState(EMPTY)
  const [filter, setFilter] = useState('all')
  const [selection, setSelection] = useState(null)
  const selectedCard = useRef(null)
  const returning = useRef(null)
  useLayoutEffect(() => {
    returning.current ??= takePreviewReturn(location, previewKey)
  }, [location, previewKey])
  const [expanded, setExpanded] = useState(false)
  const [dialogMotion, setDialogMotion] = useState(null)
  const previous = useRef(null)
  const personal = scope === 'mine'
  const hasScope = !requiresOverview || Array.isArray(overviewData?.documents)
  const emptyScope = requiresOverview && overviewData?.documents?.length === 0
  const status = !hasScope ? 'loading' : emptyScope ? 'ready' : result.status
  const refreshStamp = overviewData?.asOf ?? overviewData
  const latest = useRef(overviewData)
  useLayoutEffect(() => {
    latest.current = overviewData
  }, [overviewData])
  useEffect(() => {
    if (!hasScope || emptyScope) {
      previous.current = null
      setResult({ status: 'loading' })
      setChanged(EMPTY)
      setExpanded(false)
      setSelection(null)
      return
    }
    let current = true
    getDocumentMap(projectId).then(
      (map) => {
        if (!current) return
        const signature = signatures(previewModel(map, latest.current, personal))
        const enriched = Boolean(latest.current)
        const prior = previous.current
        setChanged(
          prior && prior.enriched === enriched
            ? new Set(
                [...signature]
                  .filter(([key, value]) => prior.signature.get(key) !== value)
                  .map(([key]) => key),
              )
            : EMPTY,
        )
        previous.current = { signature, enriched }
        setResult({ status: 'ready', map })
      },
      () => {
        if (!current) return
        previous.current = null
        setChanged(EMPTY)
        setExpanded(false)
        setResult({ status: 'error' })
      },
    )
    return () => {
      current = false
    }
  }, [projectId, refreshStamp, personal, hasScope, emptyScope, revision])

  useEffect(() => {
    if (!changed.size) return
    const timer = setTimeout(() => setChanged(EMPTY), 4000)
    return () => clearTimeout(timer)
  }, [changed])

  // Recompute the allowed set immediately, even while the map reload is pending.
  const model = useMemo(
    () => previewModel(result.map, overviewData, personal),
    [result.map, overviewData, personal],
  )
  const docs = useMemo(
    () => model.documents.filter((d) => filter === 'all' || d.status === filter),
    [model, filter],
  )
  const selected = status === 'ready' && docs.find((d) => d.id === selection)
  useLayoutEffect(() => {
    if (selection && !selected) setSelection(null)
    const id = returning.current
    if (!id || status === 'loading') return
    if (status === 'ready' && docs.some((d) => d.id === id)) {
      if (!selection) {
        setSelection(id)
        return
      }
      if (selected?.id === id) focusCard(selectedCard.current)
    }
    returning.current = null
  }, [docs, selected, selection, status])
  function openMap() {
    onNavigate?.(
      'spec-documents',
      mapSearch({
        id: selected?.id,
        accessKey,
        previewKey,
        location,
        card: selectedCard.current,
      }),
    )
  }
  function select(id) {
    setSelection(id)
    onSelectDocument?.(id)
  }
  const statusLabel = (status) =>
    STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : labels.unavailable
  const content = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          {labels.status}
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setSelection(null)
            }}
            className="rounded border border-ui-line bg-ui-surface px-2 py-1"
          >
            <option value="all">{labels.all}</option>
            {[
              ...new Set([
                ...model.documents.map((d) => d.status),
                ...(filter === 'all' ? [] : [filter]),
              ]),
            ].map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {docs.length ? (
        <TimelineMap
          key={filter}
          from={from}
          to={to}
          clearSelection={() => setSelection(null)}
          documents={docs}
          links={model.links}
          orphans={model.orphans}
          selected={selected?.id}
          selectedCard={selectedCard}
          onSelect={select}
          changed={changed}
          labels={labels}
          expanded={expanded}
        />
      ) : (
        <p role="status" className="py-6 text-sm">
          {filter !== 'all' ? labels.empty : personal ? labels.mineEmpty : t('dmap.empty.title')}
        </p>
      )}
      {selected && (
        <section
          aria-label={selected.title}
          className="min-w-0 rounded-lg border border-ui-line bg-ui-surface p-3 text-sm [overflow-wrap:anywhere]"
        >
          <h4 className="font-semibold">
            {selected.code} · {selected.title}
          </h4>
          <dl className="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt>{labels.status}</dt>
            <dd>{statusLabel(selected.status)}</dd>
            <dt>{t('spec.col.owner')}</dt>
            <dd>{selected.owner || labels.unavailable}</dd>
            <dt>{labels.products}</dt>
            <dd>
              {selected.productNames === null
                ? labels.unavailable
                : selected.productNames.length
                  ? selected.productNames.map((n) => n || labels.unavailable).join(', ')
                  : labels.none}
            </dd>
            <dt>{labels.pending}</dt>
            <dd>{selected.pending ?? labels.unavailable}</dd>
          </dl>
          {onNavigate && (
            <button
              type="button"
              className="btn-secondary mt-2"
              onClick={() => onNavigate('spec-document', `doc=${encodeURIComponent(selected.id)}`)}
            >
              {labels.open}
            </button>
          )}
        </section>
      )}
    </>
  )
  return (
    <section className="card min-w-0 p-5 lg:col-span-2">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3>
          <button
            type="button"
            onClick={openMap}
            className="ui-focus flex flex-wrap items-center gap-3 rounded text-sm font-bold text-ui-text"
          >
            {t('dmap.view.map')}{' '}
            <span className="inline-flex items-center gap-1 text-xs text-ui-accent-soft-fg">
              {selected ? labels.openMap : t('dmap.menu.open')} <IconChevron size={14} />
            </span>
          </button>
        </h3>
        {status === 'ready' && model.documents.length > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            className="btn-secondary"
            onClick={(e) => {
              e.currentTarget.focus()
              setDialogMotion(e.currentTarget.closest('[data-motion]')?.dataset.motion)
              setExpanded(true)
            }}
          >
            {labels.expand}
          </button>
        )}
      </div>
      {status !== 'ready' ? (
        <div
          role={status === 'error' ? 'alert' : 'status'}
          className="grid min-h-40 place-content-center gap-2 text-sm"
        >
          {t(`dmap.${status}`)}
          {status === 'error' && (
            <button type="button" onClick={() => setRevision((r) => r + 1)}>
              {t('app.retry')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">{!expanded && content}</div>
      )}
      {expanded &&
        hasScope &&
        status === 'ready' &&
        !emptyScope &&
        createPortal(
          <Modal open onClose={() => setExpanded(false)} fullScreen title={t('dmap.view.map')}>
            <div data-motion={dialogMotion} className="space-y-3">
              {onNavigate && (
                <button type="button" className="btn-secondary" onClick={openMap}>
                  {labels.openMap}
                </button>
              )}
              {content}
            </div>
          </Modal>,
          document.body,
        )}
    </section>
  )
}

export default function DocumentMapPreview({
  projectId,
  scope = 'project',
  from,
  to,
  overviewData,
  onNavigate,
  onSelectDocument,
}) {
  const access = useReadAccessScope(projectId)
  const Preview = useInRouterContext() ? RoutedPreview : ScopedPreview
  const { can } = useAuth()
  // A retained DTO may still belong to the previous reader even if both can read this project.
  const [snapshot, setSnapshot] = useState({ data: overviewData, access: access.key })
  if (snapshot.data !== overviewData) setSnapshot({ data: overviewData, access: access.key })
  if (!access.enabled || !can('read')) return null
  const matches =
    (snapshot.data !== overviewData || snapshot.access === access.key) &&
    overviewData?.project?.id === projectId &&
    overviewData.scope === scope &&
    (!from || overviewData.range?.from === from) &&
    (!to || overviewData.range?.to === to)
  const previewKey = JSON.stringify([access.key, scope, from, to])
  return (
    <Preview
      key={previewKey}
      previewKey={previewKey}
      accessKey={access.key}
      projectId={projectId}
      scope={scope}
      from={from}
      to={to}
      requiresOverview={scope === 'mine' || overviewData !== undefined}
      overviewData={matches ? overviewData : null}
      onNavigate={onNavigate}
      onSelectDocument={onSelectDocument}
    />
  )
}
