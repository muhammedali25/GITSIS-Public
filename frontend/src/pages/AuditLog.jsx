// ============================================================================
//  AuditLog.jsx  —  Degisiklik Tarihcesi (Audit Log) sayfasi.
//  Tum mutasyonlar: kim, ne zaman, hangi alan, eski -> yeni deger.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import useLoadMoreSentinel from '../hooks/useLoadMoreSentinel.js'
import { useLang } from '../context/LanguageContext.jsx'
import { formatDateTime, humanizeIds, normalizePage } from '../utils/format.js'
import * as data from '../services/dataService.js'
import { saveBlob } from '../utils/download.js'
import { IconSearch, IconHistory } from '../components/common/Icons.jsx'
import { fieldLabel } from '../components/baselines/baselineUtils.js'
import { actionLabel, auditText, auditValueLabel, isItemRefField } from '../utils/serverText.js'

const DELETE_STYLE = 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'

// Veriyi GERCEKTEN silen tum action turleri — hepsi ayni (rose) renkle
// gosterilir ve gerekce (reason) alani bunlarda anlamlidir.
const DELETE_ACTIONS = [
  'DELETE',
  'UNLINK',
  'ATTRIBUTE_DELETE',
  'ROLE_DELETE',
  'FIELD_DELETE',
  'PERSONNEL_DELETE',
  'SNAPSHOT_DELETE',
]

const ACTION_STYLES = {
  CREATE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  UPDATE: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  LINK: 'bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300',
  SEED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  RESET: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  ...Object.fromEntries(DELETE_ACTIONS.map((a) => [a, DELETE_STYLE])),
}

// Backend'in urettigi diger eylemler (filtre listesi).
const OTHER_ACTIONS = [
  'UNLOCK',
  'SUSPECT_CLEAR',
  'SNAPSHOT_CREATE',
  'SNAPSHOT_UPDATE',
  'SNAPSHOT_RESTORE',
  'SNAPSHOT_RESTORE_FAILED',
  'BASELINE_CREATE',
  'BASELINE_UPDATE',
  'APPROVAL_VOTE',
  'APPROVAL_REJECT_VOTE',
  'APPROVAL_CHANGES_VOTE',
  'APPROVAL_REQUEST',
  'APPROVAL_INVITE',
  'APPROVAL_WITHDRAW',
  'APPROVAL_COMMENT',
  'APPROVAL_RESET',
  'APPROVAL_SLOT_DROP',
  'DOCUMENT_APPROVAL_REQUEST',
  'DOCUMENT_APPROVE',
  'TEST_REJECT',
  'MOVE',
  'MERGE',
  'SPLIT',
  'RENAME',
  'IMPORT',
  'RESTORE',
  'PURGE',
  'ASSIGN',
  'AUTO_STATUS',
  'PARTNO_ASSIGN',
  'PARTNO_CHANGE',
  'COMMENT_CREATE',
  'COMMENT_DELETE',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_UPDATE',
  'MEMBER_ADD',
  'MEMBER_REMOVE',
]
const ACTIONS = ['CREATE', 'UPDATE', 'LINK', ...DELETE_ACTIONS, ...OTHER_ACTIONS]

const FIELD_CHIP =
  'rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-500 dark:bg-slate-800 dark:text-slate-400'

function OldNew({ oldV, newV }) {
  return (
    <>
      <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-600 line-through dark:bg-rose-950/30 dark:text-rose-400">
        {oldV}
      </span>
      <span className="text-slate-400">→</span>
      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400">
        {newV}
      </span>
    </>
  )
}

/** Satirin "alan: eski -> yeni" bolumu; alan ve sabit deger adlari burada (yalniz gorunumde) cevrilir. */
function AuditChange({ entry: e, labels, t }) {
  if (!e.field) return null
  // Yorum satirlarinda `field` ogenin kimligidir: alan adi diye gosterilmez, yalniz metin kalir.
  const itemRef = isItemRefField(e.field)
  if (itemRef && !e.oldValue && !e.newValue) return null
  const lines = itemRef ? null : diffLines(e, labels)
  if (lines)
    return (
      <div className="mt-1 space-y-1 text-xs">
        {lines.map((l) => (
          <div key={l.field} className="flex flex-wrap items-center gap-1.5">
            <span className={FIELD_CHIP}>{fieldLabel(l.field, t, e.entityType)}:</span>
            <OldNew
              oldV={auditValueLabel(e.entityType, l.field, l.oldV, t)}
              newV={auditValueLabel(e.entityType, l.field, l.newV, t)}
            />
          </div>
        ))}
      </div>
    )
  const value = (v) => {
    const raw = String(v ?? '—')
    return itemRef
      ? humanizeIds(raw, labels)
      : humanizeIds(auditValueLabel(e.entityType, e.field, raw, t), labels)
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
      {!itemRef && (
        <span className={FIELD_CHIP}>
          {String(e.field)
            .split(',')
            .map((f) => fieldLabel(f.trim(), t, e.entityType))
            .join(', ')}
        </span>
      )}
      <OldNew oldV={value(e.oldValue)} newV={value(e.newValue)} />
    </div>
  )
}

// Sunucu tarafli sayfalama: tek istekte en fazla AUDIT_PAGE kayit (sunucu <=500).
export const AUDIT_PAGE = 100
// Arama kutusu yazimi bu kadar durunca sunucuya sorulur.
export const AUDIT_DEBOUNCE_MS = 350

// Sunucunun entityType filtresi icin bildigi varlik turleri.
const ENTITY_TYPES = [
  'requirement',
  'testcase',
  'glossary',
  'link',
  'component',
  'snapshot',
  'document',
]

const MAX_VAL = 80
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const clip = (v, labels) => {
  const raw = v == null || v === '' ? '—' : typeof v === 'string' ? v : JSON.stringify(v)
  const s = labels ? humanizeIds(raw, labels) : raw
  return s.length > MAX_VAL ? `${s.slice(0, MAX_VAL)}…` : s
}

function parseObj(raw) {
  if (raw && typeof raw === 'object') return raw
  if (typeof raw !== 'string') return null
  try {
    const o = JSON.parse(raw)
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null
  } catch {
    return null
  }
}

/** UPDATE satiri: { alan: eski/yeni } JSON'unu "alan: eski -> yeni" satirlarina cevirir; degilse null. */
export function diffLines(e, labels) {
  const oldO = parseObj(e.oldValue)
  const newO = parseObj(e.newValue)
  if (!oldO && !newO) return null
  const fields = String(e.field || '')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
  const keys = fields.length
    ? fields
    : [...new Set([...Object.keys(oldO || {}), ...Object.keys(newO || {})])]
  return keys.map((k) => ({
    field: k,
    oldV: clip(oldO?.[k], labels),
    newV: clip(newO?.[k], labels),
  }))
}

/** UUID ise ad, cozulemezse kisaltilmis UUID; UUID degilse oldugu gibi. */
export function resolveActor(actor, nameById) {
  if (!actor) return '—'
  if (nameById.has(actor)) return nameById.get(actor)
  return UUID_RE.test(actor) ? `${actor.slice(0, 8)}…` : actor
}

/**
 * Satir aktoru: sunucunun cozdugu `actorName` / `actorUsername` istemci
 * aramasindan ONCE gelir; `actorDeleted` ise "silinmis kullanici" etiketi ister.
 * Eski sunucu (alan yok) -> resolveActor ile istemci-tarafi cozum.
 */
export function resolveActorRow(row, nameById, deletedLabel) {
  const server = row?.actorName || row?.actorUsername
  const base = server || resolveActor(row?.actor, nameById)
  return row?.actorDeleted ? `${base} (${deletedLabel})` : base
}

/**
 * Tarih araligi süzgeci (saf): `from` yerel günün başı, `to` BİTİŞ GÜNÜ DAHİL
 * olacak sekilde ertesi günün başı (sunucu `to` için "küçüktür" kullanir).
 */
export function dateRangeParams(fromDay, toDay) {
  const p = {}
  const parse = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '')
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
  }
  const f = parse(fromDay)
  const e = parse(toDay)
  if (f) p.from = f.toISOString()
  if (e) {
    e.setDate(e.getDate() + 1)
    p.to = e.toISOString()
  }
  return p
}

export default function AuditLogPage() {
  const { assignees, projectId, requirements, testCases, glossary, components } = useApp()
  const { t, lang } = useLang()
  const [q, setQ] = useState('')
  const [qApplied, setQApplied] = useState('')
  const [action, setAction] = useState('')
  const [entityType, setEntityType] = useState('')
  const [actorId, setActorId] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [exportMsg, setExportMsg] = useState(null) // { kind: 'error' | 'info', text }
  const [exporting, setExporting] = useState('')
  const epoch = useRef(0)

  // Arama kutusu: yazim durunca (debounce) sunucuya sor.
  useEffect(() => {
    const id = setTimeout(() => setQApplied(q.trim()), AUDIT_DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [q])

  // Kimlik -> okunur ad/kod haritasi: kullanici adlari + gereksinim/test/sozluk/
  // bilesen kodlari (ham UUID gosterilmez).
  const labels = useMemo(() => {
    const m = new Map()
    for (const list of [requirements, testCases, glossary, components])
      for (const r of list || []) if (r?.id) m.set(r.id, r.text_id || r.partNo || r.name || r.id)
    for (const a of assignees || []) if (a?.id) m.set(a.id, a.name || a.username || a.id)
    return m
  }, [requirements, testCases, glossary, components, assignees])

  const filterParams = useMemo(() => {
    const p = {}
    if (qApplied) p.q = qApplied
    if (action) p.action = action
    if (entityType) p.entityType = entityType
    if (actorId) p.actor = actorId
    Object.assign(p, dateRangeParams(fromDay, toDay))
    return p
  }, [qApplied, action, entityType, actorId, fromDay, toDay])

  // Ilk sayfa: filtre degisince sifirdan. Gecikmeli/eski cevaplar epoch ile elenir.
  const loadFirst = useCallback(async () => {
    if (!projectId) return
    const my = ++epoch.current
    setLoading(true)
    setError('')
    try {
      const page = normalizePage(
        await data.listAuditPage(projectId, { ...filterParams, limit: AUDIT_PAGE }),
      )
      if (my !== epoch.current) return
      setRows(page.data)
      setTotal(page.total)
      setNextCursor(page.nextCursor)
    } catch (e) {
      if (my !== epoch.current) return
      setRows([])
      setTotal(null)
      setNextCursor(null)
      setError(e?.message || String(e))
    } finally {
      if (my === epoch.current) setLoading(false)
    }
  }, [projectId, filterParams])

  useEffect(() => {
    loadFirst()
  }, [loadFirst])

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return
    const my = epoch.current
    setLoadingMore(true)
    try {
      const page = normalizePage(
        await data.listAuditPage(projectId, {
          ...filterParams,
          limit: AUDIT_PAGE,
          cursor: nextCursor,
        }),
      )
      if (my !== epoch.current) return
      setRows((cur) => [...cur, ...page.data])
      setNextCursor(page.nextCursor)
    } catch (e) {
      if (my === epoch.current) setError(e?.message || String(e))
    } finally {
      setLoadingMore(false)
    }
  }

  // Sona gelince sonraki sayfa kendiliğinden yüklenir (düğme yedek); hata varsa yeniden denemez.
  const sentinelRef = useLoadMoreSentinel(
    loadMore,
    Boolean(nextCursor) && !loading && !loadingMore && !error,
  )

  const doExport = async (format) => {
    setExportMsg(null)
    setExporting(format)
    try {
      const { blob, filename } = await data.exportAudit(projectId, format, filterParams)
      saveBlob(blob, filename)
    } catch (e) {
      setExportMsg(
        e?.status === 404
          ? { kind: 'info', text: t('audit.exportUnavailable') }
          : { kind: 'error', text: e?.message || t('audit.exportFailed') },
      )
    } finally {
      setExporting('')
    }
  }

  const shownCount = rows.length
  const totalLabel = total != null && total > shownCount ? ` / ${total}` : ''

  return (
    <div className="space-y-4">
      {/* Filtre cubugu (sunucu tarafli) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-500 dark:text-slate-400" aria-live="polite">
          <span className="font-bold text-slate-800 dark:text-slate-100" data-testid="audit-count">
            {shownCount}
            {totalLabel}
          </span>{' '}
          {t('audit.recordsSuffix')}
        </div>
        <div
          role="search"
          aria-label={t('audit.filtersLabel')}
          className="flex flex-wrap items-center gap-2.5"
        >
          <div className="relative min-w-[220px]">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <IconSearch size={17} />
            </span>
            <input
              type="search"
              aria-label={t('audit.searchPh')}
              className="input !py-1.5 pl-9 text-sm"
              placeholder={t('audit.searchPh')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              data-testid="audit-search"
            />
          </div>
          <select
            aria-label={t('audit.allActions')}
            className="input !py-1.5 text-sm"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            data-testid="audit-action"
          >
            <option value="">{t('audit.allActions')}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {actionLabel(a, t)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('audit.allEntities')}
            className="input !py-1.5 text-sm"
            value={entityType}
            onChange={(e) => setEntityType(e.target.value)}
            data-testid="audit-entity"
          >
            <option value="">{t('audit.allEntities')}</option>
            {ENTITY_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`audit.entity.${x}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('eke.audit.allUsers')}
            className="input !py-1.5 text-sm"
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            data-testid="audit-actor"
          >
            <option value="">{t('eke.audit.allUsers')}</option>
            {(assignees || []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || a.username || a.id}
              </option>
            ))}
          </select>
          <input
            type="date"
            aria-label={t('eke.audit.from')}
            className="input !py-1.5 text-sm"
            value={fromDay}
            max={toDay || undefined}
            onChange={(e) => setFromDay(e.target.value)}
            data-testid="audit-from"
          />
          <input
            type="date"
            aria-label={t('eke.audit.to')}
            className="input !py-1.5 text-sm"
            value={toDay}
            min={fromDay || undefined}
            onChange={(e) => setToDay(e.target.value)}
            data-testid="audit-to"
          />
          <span className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t('audit.export')}:
            </span>
            {['csv', 'jsonl'].map((f) => (
              <button
                key={f}
                type="button"
                className="btn-secondary btn-sm"
                disabled={Boolean(exporting)}
                onClick={() => doExport(f)}
                data-testid={`audit-export-${f}`}
              >
                {f.toUpperCase()}
              </button>
            ))}
          </span>
        </div>
      </div>

      {exportMsg && (
        <p
          role={exportMsg.kind === 'error' ? 'alert' : 'status'}
          data-testid="audit-export-msg"
          className={
            'rounded-lg px-3 py-2 text-xs font-medium ' +
            (exportMsg.kind === 'error'
              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300'
              : 'bg-sky-50 text-sky-800 dark:bg-sky-950/30 dark:text-sky-300')
          }
        >
          {exportMsg.text}
        </p>
      )}

      {error && (
        <p
          role="alert"
          data-testid="audit-error"
          className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300"
        >
          {error}
        </p>
      )}

      {/* Zaman cizelgesi tablosu */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400" data-testid="audit-loading">
            {t('trash.loading')}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-400">
            <IconHistory size={30} />
            <p className="text-sm font-medium">{t('audit.noMatch')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                  <th scope="col" className="px-4 py-3">
                    {t('audit.th.datetime')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('audit.th.user')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('audit.th.action')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('audit.th.object')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('audit.th.detail')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-slate-500 dark:text-slate-400">
                      {formatDateTime(e.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {resolveActorRow(e, labels, t('audit.actorDeleted'))}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold ${ACTION_STYLES[e.action] || ACTION_STYLES.SEED}`}
                      >
                        {actionLabel(e.action, t)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 align-top">
                      <span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                        {humanizeIds(e.textId, labels) || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="text-slate-700 dark:text-slate-200">
                        {humanizeIds(auditText(e.message, t, lang), labels)}
                      </div>
                      {e.reason && (
                        <div className="mt-1 rounded bg-rose-50 px-2 py-1 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                          <span className="font-semibold">{t('audit.reason')}:</span>{' '}
                          {humanizeIds(e.reason, labels)}
                        </div>
                      )}
                      <AuditChange entry={e} labels={labels} t={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {nextCursor && !loading && (
          <div className="border-t border-slate-200 p-3 text-center dark:border-slate-800">
            <div
              ref={sentinelRef}
              aria-hidden="true"
              data-testid="audit-sentinel"
              className="h-px"
            />
            <button
              type="button"
              className="btn-secondary btn-sm"
              data-testid="audit-show-more"
              disabled={loadingMore}
              onClick={loadMore}
            >
              {loadingMore
                ? t('trash.loading')
                : total != null
                  ? t('audit.showMore', { n: Math.min(AUDIT_PAGE, total - shownCount), total })
                  : t('audit.showMoreNoTotal')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
