// ============================================================================
//  VerificationFollow.jsx — Etki görünümünde, etkilenen TEK bir gereksinim için
//  aynı yerde açılan SALT OKUNUR takip (S3): gereksinim → doğrulayan test(ler)
//  ve / veya doğrulama faaliyet(ler)i → kanıt durumu (geçerli / bayat / eksik …).
//
//  Başlangıçta yalnız kısa satırlar (kimlik + tek durum cümlesi) görünür; koşum
//  listesi ve yol her satırda tek tek açılır. Durum cümlesi her zaman açıktır
//  (uyarı açılır alan arkasına saklanmaz). Yazma isteği, otomatik kapanış / onay /
//  şüphe temizleme yoktur; kararlar verificationFollow.js içindedir.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Badge, Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { visibleCodeAction } from '../verification/visibleCodeAction.js'
import { formatDateTime } from '../../utils/format.js'
import {
  FOLLOW_ACTIVITY_LIMIT,
  FOLLOW_TEST_LIMIT,
  loadVerificationFollow,
} from '../../services/verificationFollowService.js'
import { RUN_PREVIEW, buildFollow, stateCounts } from './verificationFollow.js'
import { parsePlannedMethods } from '../../utils/plannedMethods.js'

const STATE_VIEW = {
  valid: { tone: 'ok', glyph: '✓' },
  stale: { tone: 'warn', glyph: '!' },
  missing: { tone: 'err', glyph: '○' },
  unreviewed: { tone: 'warn', glyph: '!' },
  failed: { tone: 'err', glyph: '✕' },
  blocked: { tone: 'warn', glyph: '■' },
  unknown: { tone: 'neutral', glyph: '?' },
}

export const followable = (node) =>
  Boolean(node?.id) && node.entityType === 'requirement' && !node.redacted

/** Takibi açıp kapatan düğme; odak düğmede kalır. */
export function FollowButton({ node, open, panelId, onToggle, buttonRef }) {
  const { t } = useLang()
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      aria-label={t('vf.toggleOf', { code: node.code })}
      onClick={onToggle}
      data-testid={`vf-toggle-${node.id}`}
      className="ui-focus inline-flex h-6 items-center gap-1 rounded border border-ui-line bg-ui-surface px-1.5 text-[11px] font-semibold text-ui-text-2 hover:border-ui-accent hover:text-ui-text"
    >
      <span aria-hidden="true">
        <Mark>{open ? '▾' : '▸'}</Mark>
      </span>
      {t('vf.toggle')}
    </button>
  )
}

function StateBadge({ state }) {
  const { t } = useLang()
  const view = STATE_VIEW[state] || STATE_VIEW.unknown
  return (
    <Badge tone={view.tone} glyph={view.glyph} data-state={state}>
      {t(`vf.state.${state}`)}
    </Badge>
  )
}

const methodLabel = (t, method) =>
  method === undefined
    ? t('vf.method.unknown')
    : method === null
      ? t('vf.method.none')
      : parsePlannedMethods(method).length
        ? parsePlannedMethods(method)
            .map((key) => t(`vf.method.${key}`))
            .join(', ')
        : method

function sentenceOf(t, row, follow) {
  if (row.kind === 'test')
    return t(`vf.test.${row.reason}`, { version: follow.lastChange?.version ?? '?' })
  if (row.kind === 'activity')
    return t(`vf.activity.${row.reason}`, { version: row.record?.requirementVersion ?? '?' })
  if (row.kind === 'missingActivity')
    return t(`vf.missing.${row.reason}`, { method: methodLabel(t, row.family) })
  return t(`vf.missing.${row.reason}`)
}

function Basis({ label, children }) {
  return (
    <div className="flex flex-wrap gap-x-1.5">
      <dt className="font-semibold text-ui-text-2">{label}:</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere] text-ui-text">{children}</dd>
    </div>
  )
}

function TestDetail({ row, follow, requirementCode }) {
  const { t, lang } = useLang()
  const runLine = (run) =>
    t('vf.detail.run', {
      seq: run.seq ?? '?',
      result: t(`vf.result.${run.result}`),
      at: formatDateTime(run.executedAt),
    })
  const shown = row.runs.slice(0, RUN_PREVIEW)
  const verb = lang === 'en' ? row.link?.verbEn : row.link?.verbTr
  return (
    <div className="space-y-1.5 text-[12px]">
      <p className="font-mono text-[11px] text-ui-text-2" data-testid="vf-path">
        <span className="font-sans font-semibold">{t('vf.detail.path')}: </span>
        {requirementCode} → {verb || t('vf.detail.verifiedBy')} → {row.code}
      </p>
      <dl className="space-y-0.5" data-testid="vf-basis">
        <Basis label={t('vf.detail.link')}>
          {t(row.linkSuspect ? 'vf.detail.link.suspect' : 'vf.detail.link.clean')}
        </Basis>
        <Basis label={t('vf.detail.lastChange')}>
          {follow.lastChange
            ? t('vf.detail.lastChange.value', {
                version: follow.lastChange.version,
                at: formatDateTime(follow.lastChange.at),
              })
            : t('vf.detail.lastChange.unknown')}
        </Basis>
        <Basis label={t('vf.detail.validRun')}>
          {row.run ? runLine(row.run) : t('vf.detail.validRun.none')}
        </Basis>
      </dl>
      {shown.length > 0 && (
        <div>
          <p className="font-semibold text-ui-text-2">{t('vf.detail.runs')}</p>
          <ul className="mt-0.5 space-y-0.5" data-testid="vf-runs">
            {shown.map((run) => (
              <li key={run.id} className="flex flex-wrap items-center gap-1.5 text-ui-text">
                <span className="tabular-nums">{runLine(run)}</span>
                {run.stale === false && <Badge tone="neutral">{t('vf.detail.run.valid')}</Badge>}
                {run.stale === true && (
                  <Badge tone="warn" glyph="!">
                    {t('vf.detail.run.stale')}
                  </Badge>
                )}
                {row.run?.id === run.id && (
                  <Badge tone="accent">{t('vf.detail.run.deciding')}</Badge>
                )}
              </li>
            ))}
          </ul>
          {row.runs.length > shown.length && (
            <p className="mt-0.5 text-[11px] text-ui-text-3">
              {t('vf.detail.runs.more', { n: row.runs.length - shown.length })}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function ActivityDetail({ row, requirementCode, name }) {
  const { t } = useLang()
  const shown = row.records.slice(0, RUN_PREVIEW)
  return (
    <div className="space-y-1.5 text-[12px]">
      <p className="text-[11px] text-ui-text-2" data-testid="vf-path">
        <span className="font-semibold">{t('vf.detail.path')}: </span>
        <span className="font-mono">{requirementCode}</span> → {t('vf.detail.verifiedByActivity')} →{' '}
        {name}
      </p>
      <p className="font-semibold text-ui-text-2">{t('vf.detail.records')}</p>
      <ul className="space-y-0.5" data-testid="vf-records">
        {shown.map((record) => (
          <li key={record.id} className="flex flex-wrap items-center gap-1.5 text-ui-text">
            <span className="tabular-nums">
              {t('vf.detail.record', {
                result: t(`vf.result.${record.result}`),
                at: formatDateTime(record.recordedAt),
                version: record.requirementVersion ?? '?',
              })}
            </span>
            {record.current === true ? (
              <Badge tone="neutral">{t('vf.detail.record.current')}</Badge>
            ) : (
              <Badge tone="warn" glyph="!">
                {t('vf.detail.record.stale')}
              </Badge>
            )}
            <span className="min-w-0 text-ui-text-2 [overflow-wrap:anywhere]">
              {record.evidence?.fileName
                ? t('vf.detail.evidence', { file: record.evidence.fileName })
                : t('vf.detail.evidence.none')}
            </span>
          </li>
        ))}
      </ul>
      {row.records.length > shown.length && (
        <p className="text-[11px] text-ui-text-3">
          {t('vf.detail.runs.more', { n: row.records.length - shown.length })}
        </p>
      )}
    </div>
  )
}

function FollowRow({ row, follow, requirementCode, panelId, onFilter }) {
  const { t, lang } = useLang()
  const [open, setOpen] = useState(false)
  const toggleRef = useRef(null)
  const toggle = () => {
    setOpen((value) => !value)
    toggleRef.current?.focus()
  }
  const expandable = row.kind === 'test' || row.kind === 'activity'
  const detailId = `${panelId}-${row.key}`
  const activityName =
    row.kind === 'activity'
      ? (lang === 'en' ? row.nameEn || row.nameTr : row.nameTr || row.nameEn) || row.code
      : ''
  const identity =
    row.kind === 'test' ? (
      <>
        <span className="font-mono text-xs font-bold text-ui-text">{row.code}</span>
        <span className="text-[11px] text-ui-text-3">{t('vf.kind.test')}</span>
      </>
    ) : row.kind === 'activity' ? (
      <>
        <span className="text-xs font-bold text-ui-text">{activityName}</span>
        <span className="text-[11px] text-ui-text-3">
          {t('vf.kind.activity', { method: methodLabel(t, row.family) })}
        </span>
      </>
    ) : null
  const line = (
    <>
      {expandable && (
        <span aria-hidden="true" className="text-ui-text-3">
          <Mark>{open ? '▾' : '▸'}</Mark>
        </span>
      )}
      {identity}
    </>
  )
  const lineClass = 'flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5'
  return (
    <li
      {...(expandable ? actionTarget : {})}
      data-testid={`vf-row-${row.key}`}
      data-state={row.state}
      className="min-w-0 rounded-md border border-ui-line bg-ui-surface"
    >
      <div className={lineClass}>
        {expandable && (
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            aria-controls={open ? detailId : undefined}
            onClick={toggle}
            data-testid={`vf-row-toggle-${row.key}`}
            className="ui-focus inline-flex flex-wrap items-center gap-2 rounded-md text-left"
          >
            {line}
          </button>
        )}
        <StateBadge state={row.state} />
        <span className="min-w-0 flex-1 basis-56 text-[12px] text-ui-text [overflow-wrap:anywhere]">
          {sentenceOf(t, row, follow)}
        </span>
        {expandable && (
          <ContextActions
            label={activityName || row.code}
            items={[
              {
                key: 'details',
                label: open
                  ? lang === 'en'
                    ? 'Hide details'
                    : 'Ayrıntıları gizle'
                  : row.kind === 'test'
                    ? lang === 'en'
                      ? 'Show run details'
                      : 'Koşum ayrıntılarını göster'
                    : lang === 'en'
                      ? 'Show activity records'
                      : 'Faaliyet kayıtlarını göster',
                onSelect: toggle,
              },
              {
                key: 'filter',
                label: lang === 'en' ? 'Show same status' : 'Aynı durumdakileri göster',
                onSelect: () => onFilter(row.state),
              },
              (row.kind === 'test' || activityName === row.code) &&
                visibleCodeAction(
                  row.code,
                  lang,
                  lang === 'en' ? 'Copy visible code' : 'Görünen kodu kopyala',
                ),
            ]}
          />
        )}
      </div>
      {expandable && open && (
        <div id={detailId} className="border-t border-ui-line px-2 py-1.5">
          {row.kind === 'test' ? (
            <TestDetail row={row} follow={follow} requirementCode={requirementCode} />
          ) : (
            <ActivityDetail row={row} requirementCode={requirementCode} name={activityName} />
          )}
        </div>
      )}
    </li>
  )
}

/** Takip paneli: açıldığında okur; kapatma düğmesi odağı çağıran düğmeye verir. */
export function FollowPanel({ projectId, node, id, onClose }) {
  const { t, lang } = useLang()
  const [filter, setFilter] = useState(null)
  const { model } = useDataModel()
  const [state, setState] = useState({ loading: true, error: false, follow: null })
  const seq = useRef(0)
  const linkKey = (model?.verificationLinkTypes || []).join(',')

  const load = useCallback(async () => {
    const mine = ++seq.current
    setFilter(null)
    setState({ loading: true, error: false, follow: null })
    try {
      const source = await loadVerificationFollow(projectId, node.id, {
        linkTypes: linkKey ? linkKey.split(',') : [],
      })
      if (mine === seq.current)
        setState({ loading: false, error: false, follow: buildFollow(source) })
    } catch {
      if (mine === seq.current) setState({ loading: false, error: true, follow: null })
    }
  }, [projectId, node.id, linkKey])

  useEffect(() => {
    load()
    return () => {
      seq.current += 1
    }
  }, [load])

  const { follow } = state
  const counts = follow
    ? stateCounts(follow)
        .map(([s, n]) => t('vf.count', { n, state: t(`vf.state.${s}`).toLocaleLowerCase() }))
        .join(' · ')
    : ''
  return (
    <section
      id={id}
      aria-label={t('vf.region', { code: node.code })}
      data-testid={`vf-panel-${node.id}`}
      className="mt-2 min-w-0 space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-2 text-left"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          {follow ? (
            <>
              <p className="text-xs font-semibold text-ui-text" data-testid="vf-summary">
                {t('vf.summary', {
                  code: node.code,
                  version: follow.version ?? t('vf.version.unknown'),
                  method: methodLabel(t, follow.planned),
                })}
              </p>
              {counts && (
                <p className="text-[12px] text-ui-text-2" data-testid="vf-counts">
                  {t('vf.summary.counts', { counts })}
                </p>
              )}
            </>
          ) : (
            <p className="text-xs font-semibold text-ui-text">
              {t('vf.region', { code: node.code })}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Badge tone="neutral">{t('vf.readOnly')}</Badge>
          <Button size="sm" variant="ghost" onClick={onClose} data-testid="vf-close">
            {t('vf.close')}
          </Button>
        </div>
      </div>
      {state.loading && (
        <p role="status" className="text-[12px] text-ui-text-3">
          {t('vf.loading')}
        </p>
      )}
      {state.error && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-[12px] text-ui-err">
          {t('vf.error')}
          <Button size="sm" onClick={load} data-testid="vf-retry">
            {t('vf.retry')}
          </Button>
        </p>
      )}
      {follow && (
        <>
          {follow.hidden > 0 && (
            <p className="text-[12px] text-ui-text-2" data-testid="vf-hidden">
              <span aria-hidden="true">🔒 </span>
              {t('vf.hidden', { n: follow.hidden })}
            </p>
          )}
          {filter && (
            <Button size="sm" onClick={() => setFilter(null)}>
              {t('vf.state.' + filter)} · {lang === 'en' ? 'Clear filter' : 'Süzgeci temizle'}
            </Button>
          )}
          {follow.rows.length > 0 && (
            <ul className="space-y-1.5" data-testid="vf-rows">
              {follow.rows
                .filter((row) => !filter || row.state === filter)
                .map((row) => (
                  <FollowRow
                    onFilter={setFilter}
                    key={row.key}
                    row={row}
                    follow={follow}
                    requirementCode={node.code}
                    panelId={id}
                  />
                ))}
            </ul>
          )}
          {follow.moreTests && (
            <p className="text-[11px] text-ui-text-3">
              {t('vf.moreTests', { n: FOLLOW_TEST_LIMIT })}
            </p>
          )}
          {follow.moreActivities && (
            <p className="text-[11px] text-ui-text-3">
              {t('vf.moreActivities', { n: FOLLOW_ACTIVITY_LIMIT })}
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** Düğme + panel durumunu taşıyan kanca: kapatınca odak düğmeye döner. */
export function useFollow(node) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef(null)
  const panelId = `vf-${node?.key || node?.id}`
  return {
    open,
    panelId,
    buttonRef,
    toggle: () => setOpen((value) => !value),
    close: () => {
      setOpen(false)
      buttonRef.current?.focus()
    },
  }
}
