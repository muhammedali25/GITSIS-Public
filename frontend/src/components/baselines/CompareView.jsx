// ============================================================================
//  CompareView.jsx — Baseline ↔ baseline / baseline ↔ güncel karşılaştırma (11 §5, akış 9.2).
//  Seçiciler, özet sayılar, belge sırasında satır içi kırmızı çizgi (ana görünüm) ya da türe göre
//  gruplu liste, süzgeçler (grup, arama), sayfalama (nextOffset), dışa aktarma (DOCX / HTML / XLSX)
//  ve toplu dönüş (seçili maddeleri baseline'a döndür / belgeyi bu baseline'a döndür).
// ============================================================================
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canExportStructured } from '../../utils/documentOwnership.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { linkTypeLabel } from '../../utils/valueLabels.js'
import { baselineName } from '../../utils/baselineLabels.js'
import { versionNumber } from '../../utils/docRevision.js'
import { Badge, Button, IconButton, Select, SkeletonRows } from '../ui/index.js'
import { IconSort } from '../common/glyphs.jsx'
import { Printer } from '../common/ActionScenes.jsx'
import { LIVE, exportDocDiff, getDocDiff } from '../../services/docBaselineService.js'
import BlExportMenu from './BlExportMenu.jsx'
import BaselineImpactReport from './BaselineImpactReport.jsx'
import BulkRevertDialog from './BulkRevertDialog.jsx'
import { ApprovalChange, AttributeChanges, FieldChangeView } from './FieldChanges.jsx'
import { changedVersion, useDeltaMotion } from '../spec/history/versionMotion.jsx'
import {
  CHANGE_GROUPS,
  baselineErrorText,
  changeKey,
  changeLabel,
  groupChanges,
  groupOfChange,
  revertTargetOf,
  sectionTrail,
} from './baselineUtils.js'
import { formatDateTime } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'

const PAGE = 200
const GROUP_TONE = {
  added: 'ok',
  removed: 'err',
  moved: 'info',
  content: 'neutral',
  attributes: 'neutral',
  links: 'info',
  approval: 'warn',
  compliance: 'warn',
  document: 'neutral',
}

export function ChangeRow({ c, selectable, selected, onToggle, projectId }) {
  const { t } = useLang()
  const g = groupOfChange(c)
  const target = revertTargetOf(c)
  const trail = sectionTrail(c)
  const key = changeKey(c)
  return (
    <li data-testid="change-row" data-group={g} data-key={key} className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        {selectable && target && (
          <label className="ui-check-hit -ml-1">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggle(target.entityId)}
              aria-label={t('bl.cmp.selectItem', { name: changeLabel(c) })}
              data-testid="change-select"
            />
          </label>
        )}
        <Badge tone={GROUP_TONE[g]} data-testid="change-badge">
          {t(`bl.group.${g}`)}
        </Badge>
        {c.nodeKind && c.kind === 'node' && (
          <span className="text-[11px] text-ui-text-3">{t(`spec.kind.${c.nodeKind}`)}</span>
        )}
        <span className="min-w-0 truncate text-[13px] font-semibold text-ui-text">
          {changeLabel(c)}
        </span>
        {trail && (
          <span
            className="rounded bg-ui-surface-3 px-1.5 py-0.5 font-mono text-[11px] text-ui-text-2"
            data-testid="change-section"
          >
            § {trail}
          </span>
        )}
        {c.fromVersion != null && c.toVersion != null && c.fromVersion !== c.toVersion && (
          <span className="gs-diff-piece text-[11px] tabular-nums text-ui-text-3">
            v{c.fromVersion} → v{changedVersion(c.fromVersion, c.toVersion)}
          </span>
        )}
        {c.kind === 'link' && (
          <span className="text-[11px] text-ui-text-3">
            {linkTypeLabel(c.type, t)}
            {c.external && c.otherDocumentCode ? ` · ${c.otherDocumentCode}` : ''}
          </span>
        )}
      </div>
      {(c.fields?.length > 0 || c.attributes?.length > 0 || c.approval) && (
        <div className="mt-2 space-y-1.5">
          {(c.fields || []).map((f) => (
            <FieldChangeView
              version
              key={f.field}
              fc={f}
              entityType={c.entityType}
              projectId={projectId}
            />
          ))}
          <AttributeChanges version attributes={c.attributes} entityType={c.entityType} />
          <ApprovalChange approval={c.approval} />
        </div>
      )}
    </li>
  )
}

/** Birden çok sayı, etiketteki sırayla yazılır (eklenen / çıkan / değişen). */
function Tile({ testId, label, value }) {
  return (
    <div data-testid={testId} className="min-w-0">
      <div className="text-[15px] font-semibold tabular-nums text-ui-text">
        {[value].flat().join(' / ')}
      </div>
      <div className="text-xs text-ui-text-2">{label}</div>
    </div>
  )
}

function SideLabel({ meta, t }) {
  if (!meta) return null
  return (
    <span className="text-xs text-ui-text-3">
      {meta.live ? t('bl.cmp.live') : baselineName(meta.name, t)}
      {meta.versionLabel ? ` · ${versionNumber(meta.versionLabel)}` : ''}
      {meta.createdAt ? ` · ${formatDateTime(meta.createdAt)}` : ''}
    </span>
  )
}

export default function CompareView({
  projectId,
  doc,
  docId,
  baselines,
  initialFrom = '',
  initialTo = LIVE,
  isLead = false,
  onChanged,
  onRestore,
  onError,
}) {
  const { t, lang } = useLang()
  const auth = useSafeAuth()
  const canExport = Boolean(docId && doc?.id === docId && canExportStructured(doc, projectId, auth))
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [state, setState] = useState({ loading: false, error: '', res: null, changes: [] })
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [view, setView] = useState('order')
  const [selected, setSelected] = useState(() => new Set())
  const [revertOpen, setRevertOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportSeq, nextReport] = useState(0)
  const seq = useRef(0)

  // Dışarıdan seçim değişirse (liste "Karşılaştır") güncelle.
  useEffect(() => {
    setFrom(initialFrom)
    setTo(initialTo)
  }, [initialFrom, initialTo])

  const run = useCallback(
    async (offset = 0) => {
      if (!from || !to) return
      const my = ++seq.current
      setState((s) => ({
        ...s,
        loading: true,
        error: '',
        ...(offset ? {} : { res: null, changes: [] }),
      }))
      try {
        const res = await getDocDiff(projectId, docId, { from, to, offset, limit: PAGE })
        if (my !== seq.current) return
        setState((s) => ({
          loading: false,
          error: '',
          res,
          changes: offset ? [...s.changes, ...(res.changes || [])] : res.changes || [],
        }))
        if (!offset) setSelected(new Set())
      } catch (e) {
        if (my === seq.current)
          setState((s) => ({
            ...s,
            loading: false,
            error: baselineErrorText(e, t),
            res: offset ? s.res : null,
          }))
      }
    },
    [projectId, docId, from, to, t],
  )

  useEffect(() => {
    run(0)
    return () => {
      seq.current += 1
    }
  }, [run])

  const { res, changes } = state
  // Appending a page should not replay the first visible words.
  const diffRoot = useDeltaMotion(changes === res?.changes ? res : null)
  const grouped = useMemo(() => groupChanges(changes), [changes])
  const q = foldLoose(query).trim()
  const matches = useCallback(
    (c) => !q || foldLoose(`${changeLabel(c)} ${c.label || ''} ${c.entityId || ''}`).includes(q),
    [q],
  )
  const visible = useMemo(
    () => changes.filter((c) => (group === 'all' || groupOfChange(c) === group) && matches(c)),
    [changes, group, matches],
  )
  const selectableIds = useMemo(
    () =>
      visible
        .map(revertTargetOf)
        .filter(Boolean)
        .map((x) => x.entityId),
    [visible],
  )
  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const byId = useMemo(() => new Map(baselines.map((b) => [b.id, b])), [baselines])
  const targets = [from, to].filter((x) => x && x !== LIVE && byId.has(x)).map((x) => byId.get(x))
  const sum = res?.summary
  const optionLabel = (b) =>
    `${baselineName(b.name, t)}${b.versionLabel ? ` · ${versionNumber(b.versionLabel)}` : ''}${b.kind === 'safety' ? ` (${t('bl.kind.safety')})` : ''}`
  const picker = (id, label, value, set) => (
    <label className="min-w-0 text-xs font-semibold text-ui-text-2">
      {label}
      <Select
        value={value}
        onChange={(e) => set(e.target.value)}
        data-testid={id}
        className="mt-1 w-full"
      >
        <option value="" disabled>
          {t('bl.cmp.pick')}
        </option>
        {baselines.map((b) => (
          <option key={b.id} value={b.id}>
            {optionLabel(b)}
          </option>
        ))}
        <option value={LIVE}>{t('bl.cmp.live')}</option>
      </Select>
    </label>
  )

  const list = (rows) => (
    <ul className="divide-y divide-ui-line" data-testid="change-list">
      {rows.map((c) => (
        <ChangeRow
          key={changeKey(c) + (c.field || '')}
          projectId={projectId}
          c={c}
          selectable={isLead}
          selected={(() => {
            const tg = revertTargetOf(c)
            return tg ? selected.has(tg.entityId) : false
          })()}
          onToggle={toggle}
        />
      ))}
    </ul>
  )

  return (
    <section
      ref={diffRoot}
      aria-label={t('bl.cmp.title')}
      data-testid="compare-view"
      className="space-y-3"
    >
      {reportOpen && (
        <BaselineImpactReport
          canExport={canExport}
          open
          onClose={() => setReportOpen(false)}
          projectId={projectId}
          docId={docId}
          from={from}
          to={to}
        />
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
        {picker('cmp-from', t('bl.cmp.from'), from, setFrom)}
        <IconButton
          label={t('bl.cmp.swap')}
          onClick={() => {
            setFrom(to)
            setTo(from)
          }}
          disabled={!from || !to}
          data-testid="cmp-swap"
        >
          <IconSort size={16} className="rotate-90" />
        </IconButton>
        {picker('cmp-to', t('bl.cmp.to'), to, setTo)}
      </div>
      {from && to && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="sm"
            disabled={!res}
            onClick={() => {
              nextReport((n) => n + 1)
              setReportOpen(true)
            }}
            data-testid="cmp-impact-report"
          >
            <Printer serial={reportSeq} size={16} />
            {t('ie.report.open')}
          </Button>
          {canExport && (
            <BlExportMenu
              formats={['docx', 'html', 'xlsx']}
              label={t('bl.cmp.export')}
              testId="cmp-export"
              disabled={!res}
              onExport={(format) => exportDocDiff(projectId, docId, { from, to, format, lang })}
              onError={(e) => onError?.(e)}
            />
          )}
          {isLead && (
            <>
              {selected.size > 0 && (
                <Button
                  size="sm"
                  disabled={targets.length === 0}
                  onClick={() => setRevertOpen(true)}
                  data-testid="cmp-revert-selected"
                >
                  {t('bl.cmp.revertSelected', { n: selected.size })}
                </Button>
              )}
              <Button
                size="sm"
                variant="danger"
                disabled={targets.length === 0}
                onClick={() => onRestore?.(targets[0])}
                data-testid="cmp-restore-doc"
              >
                {t('bl.act.restore')}
              </Button>
            </>
          )}
        </div>
      )}

      {res && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="cmp-sides">
          <SideLabel meta={res.from} t={t} />
          <span aria-hidden="true">→</span>
          <SideLabel meta={res.to} t={t} />
          {res.to?.partial && (
            <Badge tone="warn" glyph="!" title={t('bl.cmp.partialHint')}>
              {t('bl.cmp.partial')}
            </Badge>
          )}
        </p>
      )}

      {state.error && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="cmp-error">
          {state.error}
        </p>
      )}
      {state.loading && !res && <SkeletonRows rows={5} label={t('app.loading')} />}

      {res && (
        <>
          {res.identical ? (
            <p
              className="rounded-md border border-ui-ok/40 bg-ui-ok-bg px-3 py-2 text-[13px] font-semibold text-ui-ok"
              data-testid="cmp-identical"
            >
              ✓ {t('bl.cmp.identical')}
            </p>
          ) : (
            <div
              className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-ui-line py-3 xl:grid-cols-4"
              data-testid="cmp-summary"
            >
              <Tile testId="sum-total" label={t('bl.sum.total')} value={sum?.total ?? 0} />
              <Tile
                testId="sum-nodes"
                label={t('bl.sum.nodes')}
                value={[
                  sum?.nodes?.added ?? 0,
                  sum?.nodes?.removed ?? 0,
                  sum?.nodes?.moved ?? 0,
                  sum?.nodes?.changed ?? 0,
                ]}
              />
              <Tile
                testId="sum-items"
                label={t('bl.sum.items')}
                value={[sum?.items?.added ?? 0, sum?.items?.removed ?? 0, sum?.items?.changed ?? 0]}
              />
              <Tile
                testId="sum-attributes"
                label={t('bl.sum.attributes')}
                value={sum?.attributes?.changed ?? 0}
              />
              <Tile
                testId="sum-links"
                label={t('bl.sum.links')}
                value={[sum?.links?.added ?? 0, sum?.links?.removed ?? 0]}
              />
              <Tile
                testId="sum-approval"
                label={t('bl.sum.approval')}
                value={sum?.approval?.changed ?? 0}
              />
              <Tile
                testId="sum-compliance"
                label={t('bl.sum.compliance')}
                value={[
                  sum?.compliance?.added ?? 0,
                  sum?.compliance?.removed ?? 0,
                  sum?.compliance?.changed ?? 0,
                ]}
              />
              <Tile
                testId="sum-documents"
                label={t('bl.sum.documents')}
                value={sum?.documents?.changed ?? 0}
              />
            </div>
          )}

          {!res.identical && (
            <div className="flex flex-wrap items-center gap-2" data-testid="cmp-filters">
              <div
                role="group"
                aria-label={t('bl.cmp.filterGroup')}
                className="flex flex-wrap gap-1.5"
              >
                {['all', ...CHANGE_GROUPS].map((g) => {
                  const n = g === 'all' ? changes.length : grouped[g].length
                  if (g !== 'all' && n === 0) return null
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={group === g}
                      onClick={() => setGroup(g)}
                      data-testid={`cmp-filter-${g}`}
                      className={`ui-focus inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold ${
                        group === g
                          ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                          : 'border-ui-field text-ui-text-2 hover:bg-ui-surface-2'
                      }`}
                    >
                      {g === 'all' ? t('bl.cmp.all') : t(`bl.group.${g}`)}
                      <span className="tabular-nums text-ui-text-3">{n}</span>
                    </button>
                  )
                })}
              </div>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-ot-arama=""
                placeholder={t('bl.cmp.search')}
                aria-label={t('bl.cmp.search')}
                data-testid="cmp-search"
                className="ui-focus h-8 min-w-48 flex-1 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px]"
              />
              <div className="flex w-full items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label={t('bl.cmp.view')}
                  className="inline-flex h-8 items-center rounded-md bg-ui-surface-3 p-0.5"
                >
                  {['order', 'grouped'].map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={view === v}
                      onClick={() => setView(v)}
                      data-testid={`cmp-view-${v}`}
                      className={`ui-focus h-7 rounded px-2 text-xs font-semibold ${
                        view === v ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2'
                      }`}
                    >
                      {t(`bl.cmp.view.${v}`)}
                    </button>
                  ))}
                </div>
                {isLead && selectableIds.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="-mr-[9px]"
                    onClick={() => setSelected(new Set(selectableIds))}
                    data-testid="cmp-select-all"
                  >
                    {t('bl.cmp.selectAll', { n: selectableIds.length })}
                  </Button>
                )}
              </div>
            </div>
          )}

          {!res.identical && visible.length === 0 && (
            <p className="text-[13px] text-ui-text-3" data-testid="cmp-none">
              {t('bl.cmp.none')}
            </p>
          )}
          {view === 'order'
            ? visible.length > 0 && list(visible)
            : CHANGE_GROUPS.map((g) => {
                const rows = visible.filter((c) => groupOfChange(c) === g)
                if (!rows.length) return null
                return (
                  <section
                    key={g}
                    aria-label={t(`bl.group.${g}`)}
                    data-testid={`cmp-group-${g}`}
                    className="space-y-1.5"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wide text-ui-text-3">
                      {t(`bl.group.${g}`)} ({rows.length})
                    </h3>
                    {list(rows)}
                  </section>
                )
              })}
          <div className="flex items-center gap-3 text-xs text-ui-text-3">
            <span data-testid="cmp-loaded">
              {t('bl.cmp.loaded', { n: changes.length, total: res.total ?? changes.length })}
            </span>
            {res.nextOffset != null && (
              <Button
                size="sm"
                onClick={() => run(res.nextOffset)}
                loading={state.loading}
                data-testid="cmp-more"
              >
                {t('bl.cmp.more')}
              </Button>
            )}
          </div>
        </>
      )}

      <BulkRevertDialog
        open={revertOpen}
        onClose={() => setRevertOpen(false)}
        projectId={projectId}
        docId={docId}
        targets={targets}
        entityIds={[...selected]}
        onApplied={() => {
          onChanged?.()
          run(0)
        }}
      />
    </section>
  )
}
