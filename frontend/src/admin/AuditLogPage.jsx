// ============================================================================
//  AuditLogPage.jsx — Admin konsolu: sistem denetim kayıtları (Issue #90; madde 39).
//  Süzgeçler (tarih aralığı, eylem, kullanıcı, metin), sunucu tarafında sayfalama
//  (keyset imleci; "Daha fazla" ile devam) ve süzgeçle aynı kapsamda CSV / XLSX
//  dışa aktarım. Uçlar: /api/admin/audit-logs/{page,actions,export} — şifre/token
//  ASLA içermez (backend #88 garantisi). Proje içi geçmiş burada DEĞİL, proje
//  ekranlarındaki Denetim sayfasındadır.
// ============================================================================
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { listUsers } from '../services/adminService.js'
import { saveBlob } from '../utils/download.js'
import {
  listAuditPage,
  listAuditActions,
  exportAuditLogs,
  plusErrorText,
} from './adminPlusService.js'
import '../styles/admin-plus.css'
import { formatDateTime } from '../utils/format.js'

const PAGE = 100
const EMPTY = { from: '', to: '', action: '', userId: '', q: '' }

/** Tarih kutusu (YYYY-AA-GG, yerel gün) -> sunucu süzgeci (ISO). "Bitiş" günü dahildir. */
export function toServerFilters(f) {
  const out = { action: f.action, userId: f.userId, q: f.q.trim() }
  if (f.from) out.from = new Date(`${f.from}T00:00:00`).toISOString()
  if (f.to) {
    const d = new Date(`${f.to}T00:00:00`)
    d.setDate(d.getDate() + 1)
    out.to = d.toISOString()
  }
  return out
}

/** Bilinen sistem eylem kodları (çeviri anahtarı `eke.act.<kod>`). Bilinmeyen kod olduğu gibi gösterilir. */
export const KNOWN_ACTIONS = [
  'admin.ldap.test',
  'admin.password.failed',
  'admin.project.lead_assign',
  'admin.project_archive.export',
  'admin.smtp.test',
  'admin.system_role.create',
  'admin.system_role.delete',
  'admin.system_role.update',
  'admin.user.create',
  'admin.user.delete',
  'admin.user.unlock',
  'admin.user.update',
  'login.failed',
  'login.locked',
  'login.provider_error',
  'login.rejected_inactive',
  'login.rejected_locked',
  'login.slowdown',
  'login.success',
  'logout',
  'password.change_failed',
  'password.changed',
  'password.expired',
  'password_policy.updated',
  'password_reset.completed',
  'project_template.export',
  'project_template.create',
  'project_template.delete',
  'project_template.import',
  'project_template.update',
  'refresh.failed',
  'refresh.provider_error',
  'refresh.rejected_locked',
  'refresh.reuse_detected',
  'refresh.success',
  'admin.audit.export',
  'admin.integration.created',
  'admin.integration.deleted',
  'admin.integration.tested',
  'admin.integration.updated',
  'admin.ldap.settings.reset',
  'admin.ldap.settings.updated',
  'admin.password.changed',
  'admin.smtp.settings.reset',
  'admin.smtp.settings.updated',
  'auth.default_credentials_flagged',
  'report_retention.updated',
]

/** Eylem kodu -> okunur metin (eşleme yoksa ham kod). */
export function actionText(code, t) {
  if (!code) return '—'
  const key = `eke.act.${code}`
  const txt = t(key)
  return txt && txt !== key ? txt : code
}

// K2-F7: gizli anahtar, anahtarın PARÇALARINA (camelCase / snake_case / kebab) bakılarak tanınır;
// "key", "keyword", "tokenCount", "passwordChanged", "typeKey", "contentHash", "bypass" gizlenmez.
// - son parça bir gizli ad ise (password, pass, pwd, secret, token, pem, credential…): gizli;
// - son parça "key" ise yalnız niteleyiciyle (apiKey, privateKey, secretKey…): gizli;
// - son parça "hash" / "salt" / "digest" / "history" ise yalnız parola / gizli / jeton ile: gizli.
const SECRET_LAST = new Set([
  'password',
  'passwords',
  'passwd',
  'pass',
  'pwd',
  'passphrase',
  'secret',
  'secrets',
  'token',
  'tokens',
  'pem',
  'credential',
  'credentials',
  'cookie',
  'otp',
  'totp',
])
const KEY_QUALIFIERS = new Set([
  'api',
  'private',
  'secret',
  'signing',
  'encryption',
  'enc',
  'access',
  'ssh',
  'master',
  'session',
  'client',
  'license',
  'hmac',
  'jwt',
])
const HASH_LAST = new Set(['hash', 'hashes', 'salt', 'digest', 'history'])
const PASSWORD_WORDS = new Set([
  'password',
  'passwords',
  'passwd',
  'pass',
  'pwd',
  'secret',
  'token',
])
const keySegments = (k) =>
  String(k)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.-]+/)
    .map((x) => x.toLowerCase())
    .filter(Boolean)
export function isSecretKey(k) {
  const seg = keySegments(k)
  const last = seg[seg.length - 1]
  if (!last) return false
  if (SECRET_LAST.has(last)) return true
  const before = seg.slice(0, -1)
  if (last === 'key' || last === 'keys') return before.some((x) => KEY_QUALIFIERS.has(x))
  if (HASH_LAST.has(last)) return before.some((x) => PASSWORD_WORDS.has(x))
  return false
}
const PAIRS = [
  ['old', 'new'],
  ['before', 'after'],
  ['from', 'to'],
  ['oldValue', 'newValue'],
]
// K1-F11: gizli görünen anahtarlar iç içe nesne ve dizilerde de (eski/yeni çiftleri dahil) ayıklanır.
function redact(v, depth = 0) {
  if (v === null || typeof v !== 'object') return v
  if (depth > 8) return '…'
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1))
  const out = {}
  for (const [k, x] of Object.entries(v)) {
    if (!isSecretKey(k)) out[k] = redact(x, depth + 1)
  }
  return out
}
const show = (v) =>
  v === null || v === undefined
    ? '—'
    : typeof v === 'object'
      ? JSON.stringify(v).slice(0, 200)
      : String(v).slice(0, 200)

/** metadata -> satırlar: eski → yeni çiftleri, gerekçe ve diğer düz alanlar. Gizli anahtarlar atlanır. */
export function metadataRows(meta) {
  if (!meta || typeof meta !== 'object') return []
  const rows = []
  const used = new Set()
  for (const [a, b] of PAIRS) {
    if (a in meta && b in meta) {
      rows.push({
        key: `${a}/${b}`,
        change: true,
        oldV: show(redact(meta[a])),
        newV: show(redact(meta[b])),
      })
      used.add(a)
      used.add(b)
    }
  }
  for (const [k, v] of Object.entries(meta)) {
    if (used.has(k) || isSecretKey(k)) continue
    rows.push({ key: k, change: false, value: show(redact(v)) })
  }
  return rows
}

export default function AuditLogPage() {
  const { t } = useLang()
  const [filters, setFilters] = useState(EMPTY)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [exporting, setExporting] = useState('')
  const [error, setError] = useState('')
  const [actions, setActions] = useState([])
  const [users, setUsers] = useState([])
  const epoch = useRef(0)
  const [openRow, setOpenRow] = useState(null)

  // Metin süzgeci yazarken her tuşta istek atılmaz.
  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => (f.q === q ? f : { ...f, q })), 350)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    listAuditActions()
      .then((a) => setActions(Array.isArray(a) ? a : []))
      .catch(() => setActions([]))
    listUsers()
      .then((u) => setUsers(Array.isArray(u) ? u : []))
      .catch(() => setUsers([]))
  }, [])

  const load = useCallback(async () => {
    const my = ++epoch.current
    setLoading(true)
    setError('')
    try {
      const res = await listAuditPage(toServerFilters(filters), null, PAGE)
      if (my !== epoch.current) return
      setRows(res?.data || [])
      setTotal(res?.total ?? null)
      setCursor(res?.nextCursor || null)
    } catch (e) {
      if (my === epoch.current) setError(plusErrorText(e, t, t('admin.noLogs')))
    } finally {
      if (my === epoch.current) setLoading(false)
    }
  }, [filters, t])

  useEffect(() => {
    load()
  }, [load])

  const loadMore = async () => {
    if (!cursor) return
    const my = epoch.current
    setMore(true)
    try {
      const res = await listAuditPage(toServerFilters(filters), cursor, PAGE)
      if (my !== epoch.current) return
      setRows((r) => [...r, ...(res?.data || [])])
      setCursor(res?.nextCursor || null)
    } catch (e) {
      setError(plusErrorText(e, t, t('admin.noLogs')))
    } finally {
      setMore(false)
    }
  }

  const doExport = async (format) => {
    setExporting(format)
    setError('')
    try {
      const { blob, filename } = await exportAuditLogs(toServerFilters(filters), format)
      saveBlob(blob, filename)
    } catch (e) {
      setError(plusErrorText(e, t, t('adp.audit.exportFailed')))
    } finally {
      setExporting('')
    }
  }

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const active = Object.entries(filters).some(([, v]) => v) || q
  const actorOf = (l) =>
    l.actorName
      ? `${l.actorName}${l.actorUsername ? ` (@${l.actorUsername})` : ''}`
      : l.actorUsername || (l.userId ? l.userId.slice(0, 8) : '—')

  return (
    <div className="space-y-4">
      <form
        className="card ap-filters"
        onSubmit={(e) => e.preventDefault()}
        aria-label={t('adp.audit.filters')}
      >
        <div className="ap-filter">
          <label className="label" htmlFor="ap-a-from">
            {t('adp.audit.from')}
          </label>
          <input
            id="ap-a-from"
            type="date"
            className="input"
            value={filters.from}
            onChange={set('from')}
          />
        </div>
        <div className="ap-filter">
          <label className="label" htmlFor="ap-a-to">
            {t('adp.audit.to')}
          </label>
          <input
            id="ap-a-to"
            type="date"
            className="input"
            value={filters.to}
            onChange={set('to')}
          />
        </div>
        <div className="ap-filter">
          <label className="label" htmlFor="ap-a-action">
            {t('admin.action')}
          </label>
          <select
            id="ap-a-action"
            className="input"
            value={filters.action}
            onChange={set('action')}
          >
            <option value="">{t('adp.audit.all')}</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {actionText(a, t)}
              </option>
            ))}
          </select>
        </div>
        <div className="ap-filter">
          <label className="label" htmlFor="ap-a-user">
            {t('admin.user')}
          </label>
          <select id="ap-a-user" className="input" value={filters.userId} onChange={set('userId')}>
            <option value="">{t('adp.audit.all')}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name ? `${u.name} (@${u.username})` : `@${u.username}`}
              </option>
            ))}
          </select>
        </div>
        <div className="ap-filter ap-filter--wide">
          <label className="label" htmlFor="ap-a-q">
            {t('adp.audit.text')}
          </label>
          <input
            id="ap-a-q"
            type="search"
            className="input"
            value={q}
            maxLength={200}
            placeholder={t('adp.audit.textPh')}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="ap-filter-actions">
          {active && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              onClick={() => {
                setQ('')
                setFilters(EMPTY)
              }}
            >
              {t('adp.audit.clear')}
            </button>
          )}
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={Boolean(exporting)}
            onClick={() => doExport('csv')}
            data-testid="audit-export-csv"
          >
            {exporting === 'csv' ? t('adp.audit.exporting') : 'CSV'}
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={Boolean(exporting)}
            onClick={() => doExport('xlsx')}
            data-testid="audit-export-xlsx"
          >
            {exporting === 'xlsx' ? t('adp.audit.exporting') : 'XLSX'}
          </button>
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="ap-note ap-note--error flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={load}>
            {t('app.retry')}
          </button>
        </div>
      )}

      {loading ? (
        <div className="card text-sm text-slate-500" role="status">
          {t('admin.loading')}
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          {total !== null && (
            <p
              className="px-4 pt-3 text-xs text-slate-500 dark:text-slate-400"
              data-testid="audit-count"
              aria-live="polite"
            >
              {t('adp.audit.count', { shown: rows.length, total })}
            </p>
          )}
          <table className="w-full text-sm">
            <caption className="sr-only">{t('admin.auditLogs')}</caption>
            <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t('admin.date')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.action')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.actor')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.user')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.ip')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-slate-500" colSpan={5}>
                    {active ? t('adp.audit.noMatch') : t('admin.noLogs')}
                  </td>
                </tr>
              )}
              {rows.map((l) => {
                const meta = metadataRows(l.metadata)
                const isOpen = openRow === l.id
                return (
                  <Fragment key={l.id}>
                    <tr className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                        {formatDateTime(l.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">
                        <button
                          type="button"
                          className="flex items-center gap-1.5 text-left text-sm hover:underline"
                          aria-expanded={isOpen}
                          aria-label={t('eke.audit.details', { action: actionText(l.action, t) })}
                          title={l.action}
                          onClick={() => setOpenRow(isOpen ? null : l.id)}
                          data-testid="audit-row-toggle"
                        >
                          <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
                          {actionText(l.action, t)}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {actorOf(l)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {l.targetUsername || l.metadata?.username || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-500">
                        {l.ip || '—'}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="border-b border-slate-100 bg-slate-50 dark:border-slate-800/60 dark:bg-slate-800/30">
                        <td
                          colSpan={5}
                          className="px-4 py-3 text-sm"
                          data-testid="audit-row-detail"
                        >
                          <p className="mb-1 font-mono text-xs text-slate-500">{l.action}</p>
                          {meta.length === 0 ? (
                            <p className="text-slate-500">{t('eke.audit.noMeta')}</p>
                          ) : (
                            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                              {meta.map((m) => (
                                <Fragment key={m.key}>
                                  <dt className="text-slate-500">
                                    {t(`eke.audit.meta.${m.key}`) === `eke.audit.meta.${m.key}`
                                      ? m.key
                                      : t(`eke.audit.meta.${m.key}`)}
                                  </dt>
                                  <dd className="break-words text-slate-800 dark:text-slate-100">
                                    {m.change ? `${m.oldV} → ${m.newV}` : m.value}
                                  </dd>
                                </Fragment>
                              ))}
                            </dl>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          {cursor && (
            <div className="flex justify-center p-3">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={loadMore}
                disabled={more}
                data-testid="audit-more"
              >
                {more ? t('admin.loading') : t('adp.audit.more')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
