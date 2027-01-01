// ============================================================================
//  AuditLogPage.jsx — Admin konsolu: sistem denetim kayıtları (Issue #90; madde 39).
//  Süzgeçler (tarih aralığı, eylem, kullanıcı, metin), sunucu tarafında sayfalama
//  (keyset imleci; "Daha fazla" ile devam) ve süzgeçle aynı kapsamda CSV / XLSX
//  dışa aktarım. Uçlar: /api/admin/audit-logs/{page,actions,export} — şifre/token
//  ASLA içermez (backend #88 garantisi). Proje içi geçmiş burada DEĞİL, proje
//  ekranlarındaki Denetim sayfasındadır.
// ============================================================================
import Mark from '../components/common/Mark.jsx'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { BAR_ICONS } from '../components/common/actionIcons.js'
import { IconDownload } from '../components/common/Icons.jsx'
import { Button, EmptyState, Input, Menu, SearchInput, Select } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import { listUsers } from '../services/adminService.js'
import { saveBlob } from '../utils/download.js'
import ActionMark from '../components/ui/ActionMark.jsx'
import useOutcome from '../components/ui/useOutcome.js'
import {
  listAuditPage,
  listAuditActions,
  exportAuditLogs,
  plusErrorText,
} from './adminPlusService.js'
import { formatDateTime } from '../utils/format.js'
import { roleDisplayName } from '../utils/roles.js'
import { clearanceDisplay } from '../utils/clearance.js'
import { AdminCount, AdminList, AdminNote } from './AdminParts.jsx'
import AdminSlot from './AdminSlot.jsx'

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
  'admin.text_id_editors.update',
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
  'admin.backup.external',
  'admin.backup.started',
  'admin.backup.finished',
  'admin.password_reset.resolved',
  'admin.password_reset.rejected',
  'admin.project.archive',
  'admin.project.unarchive',
  'password_reset.requested',
  'password_reset.mail_sent',
  'password_reset.mail_skipped',
  'password_reset.mail_failed',
  'password_reset.rate_limited',
  'user.role.carried',
  'migration.comment_threads',
  'migration.data_model',
  'migration.doctype_generated_inactive',
  'migration.document_titles',
  'migration.documents',
  'migration.project_roles',
  'migration.project_roles.summary',
  'migration.user_roles',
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

const ROLE_FIELDS = ['roles', 'roleKey', 'role']

/** Hesap güncellemesinde değişen bilgiler. Rol alanları tek bilgidir, parola kararı parolayla gider. */
function changedKinds(meta) {
  const names = new Set([...Object.keys(meta?.changes ?? {}), ...(meta?.fields ?? [])])
  if (ROLE_FIELDS.some((f) => names.has(f))) {
    for (const f of ROLE_FIELDS) names.delete(f)
    names.add('role')
  }
  if (names.has('password')) names.delete('mustChangePassword')
  return [...names]
}

/** `admin.user.update` satırının adı: tek bilgi değiştiyse o iş, birden çoksa "Hesap güncellendi". */
export function userUpdateTitle(meta, t) {
  const kinds = changedKinds(meta)
  const [kind] = kinds
  if (kinds.length === 1) {
    const to = meta.changes?.isActive?.to
    if (kind === 'isActive' && typeof to === 'boolean')
      return t(`eke.act.user.${to ? 'enabled' : 'disabled'}`)
    if (kind === 'password') return t('eke.act.user.password')
    if (['role', 'email', 'name'].includes(kind) && meta.changes) return t(`eke.act.user.${kind}`)
  }
  return t('eke.act.user.many')
}

const rowTitle = (l, t) =>
  l.action === 'admin.user.update' ? userUpdateTitle(l.metadata, t) : actionText(l.action, t)

function accountValue(field, value, t) {
  if (value === null || value === undefined || value === '') return '—'
  if (field === 'isActive') return t(`eke.audit.meta.isActive.${value ? 'on' : 'off'}`)
  if (ROLE_FIELDS.includes(field))
    return (
      [value]
        .flat()
        .map((key) => roleDisplayName(key, null, t))
        .join(', ') || '—'
    )
  if (field === 'clearanceLevel') return clearanceDisplay(value, t)
  if (typeof value === 'boolean') return t(`eke.audit.meta.${value ? 'yes' : 'no'}`)
  return show(redact(value))
}

/** Hesap güncellemesinin ayrıntısı: önce değişen bilgiler, en sonda kimlikler. */
function accountRows(meta, t, lang) {
  const { targetUsername, changes = {}, fields = [], sessionsRevoked, ip, ...rest } = meta
  const label = (key) => {
    const text = t(`eke.audit.meta.${key}`)
    return text === `eke.audit.meta.${key}` ? key : text
  }
  const names = Object.keys(changes).filter(
    (f) => !isSecretKey(f) && !(changes.roles && (f === 'roleKey' || f === 'role')),
  )
  const rows = [
    targetUsername && { key: 'targetUsername', value: `@${targetUsername}` },
    ...names.map((f) => ({
      key: f,
      label: label(f === 'role' ? 'roleKey' : f),
      value: `${accountValue(f, changes[f]?.from, t)} → ${accountValue(f, changes[f]?.to, t)}`,
    })),
    fields.includes('password') && {
      key: 'password',
      label: t('eke.act.user.password'),
      value: t('eke.audit.meta.yes'),
    },
    // Eski kayıtta yalnız alan adları vardır.
    !meta.changes &&
      fields.some((f) => f !== 'password') && {
        key: 'changedFields',
        label: fieldLabels.changedFields[lang === 'en' ? 1 : 0],
        value: fields
          .filter((f) => f !== 'password')
          .map((f) => label(f === 'role' ? 'roleKey' : f))
          .join(', '),
      },
    sessionsRevoked === true && { key: 'sessionsRevoked', value: t('eke.audit.meta.yes') },
    ip && { key: 'ip', value: ip },
  ].filter(Boolean)
  return [
    ...rows.map((row) => ({ label: label(row.key), ...row })),
    ...metadataRows(rest).map((row) => ({ key: row.key, ...displayRow(row, t, lang) })),
  ]
}

// Only format the already redacted display rows. Unknown fields and codes stay verbatim.
const fieldLabels = {
  userId: ['Kullanıcı kimliği', 'User ID'],
  targetUserId: ['Hedef kullanıcı kimliği', 'Target user ID'],
  userAgent: ['Tarayıcı bilgisi', 'Browser information'],
  roleKey: ['Rol kodu', 'Role code'],
  projectId: ['Proje kimliği', 'Project ID'],
  templateId: ['Şablon kimliği', 'Template ID'],
  changedFields: ['Değişen alanlar', 'Changed fields'],
  format: ['Dosya biçimi', 'File format'],
  count: ['Kayıt sayısı', 'Record count'],
}

function displayRow(row, t, lang) {
  if (row.change) {
    const label =
      row.key === 'from/to'
        ? `${t('eke.audit.from')} → ${t('eke.audit.to')}`
        : t('eke.audit.meta.old/new')
    return { label, value: `${row.oldV} → ${row.newV}` }
  }
  const { key, value } = row
  if (key === 'provider' || key === 'authProvider') {
    const code = value.toLowerCase()
    return {
      label: t('account.profile.provider'),
      value: code === 'local' || code === 'ldap' ? t(`account.provider.${code}`) : value,
    }
  }
  if (key === 'action') return { label: t('admin.action'), value: actionText(value, t) }
  if (key === 'external')
    return {
      label: t('eke.audit.meta.external'),
      value: t(`eke.audit.meta.${value === 'true' ? 'yes' : 'no'}`),
    }
  if (key === 'role' || key === 'status') return { label: t(`admin.${key}`), value }
  const labelKey = `eke.audit.meta.${key}`
  const label = t(labelKey)
  if (label !== labelKey) return { label, value }
  return {
    label: Object.hasOwn(fieldLabels, key) ? fieldLabels[key][lang === 'en' ? 1 : 0] : key,
    value,
  }
}

export default function AuditLogPage() {
  const { t, lang } = useLang()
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

  const [exportMark, markExport] = useOutcome()
  const doExport = async (format) => {
    setExporting(format)
    setError('')
    try {
      const { blob, filename } = await exportAuditLogs(toServerFilters(filters), format)
      saveBlob(blob, filename)
      markExport('success')
    } catch (e) {
      setError(plusErrorText(e, t, t('adp.audit.exportFailed')))
      markExport('error')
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
    <div className="gx-admin-page">
      <AdminCount
        unit="adp.count.records"
        shown={rows.length}
        total={total}
        data-testid="audit-count"
      />
      <AdminSlot name="action">
        <Menu
          label={t('adp.audit.export')}
          triggerClassName="btn-secondary"
          buttonProps={{
            'data-testid': 'audit-export',
            'data-icon-only': '',
            disabled: Boolean(exporting),
          }}
          trigger={
            <>
              <ActionMark state={exporting ? 'pending' : exportMark()}>
                <BAR_ICONS.export size={17} />
              </ActionMark>
              {exporting ? t('adp.audit.exporting') : t('adp.audit.export')}
            </>
          }
          items={['csv', 'xlsx'].map((format) => ({
            key: format,
            label: format.toUpperCase(),
            icon: <IconDownload size={14} />,
            testId: `audit-export-${format}`,
            onSelect: () => doExport(format),
          }))}
        />
      </AdminSlot>
      <form
        className="grid shrink-0 grid-cols-2 gap-2 xl:grid-cols-[minmax(12rem,1fr)_repeat(2,8.75rem)_repeat(2,12.5rem)]"
        onSubmit={(e) => e.preventDefault()}
        aria-label={t('adp.audit.filters')}
      >
        <SearchInput
          id="ap-a-q"
          className="col-span-2 xl:col-span-1"
          aria-label={t('adp.audit.text')}
          value={q}
          maxLength={200}
          placeholder={t('adp.audit.textPh')}
          onChange={(e) => setQ(e.target.value)}
        />
        {['from', 'to'].map((k) => (
          <Input
            key={k}
            id={`ap-a-${k}`}
            type="date"
            aria-label={t(`adp.audit.${k}`)}
            title={t(`adp.audit.${k}`)}
            value={filters[k]}
            onChange={set(k)}
          />
        ))}
        <Select
          id="ap-a-action"
          aria-label={t('admin.action')}
          value={filters.action}
          onChange={set('action')}
        >
          <option value="">{t('adp.audit.allActions')}</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {actionText(a, t)}
            </option>
          ))}
        </Select>
        <Select
          id="ap-a-user"
          aria-label={t('admin.user')}
          value={filters.userId}
          onChange={set('userId')}
        >
          <option value="">{t('adp.audit.allUsers')}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name ? `${u.name} (@${u.username})` : `@${u.username}`}
            </option>
          ))}
        </Select>
      </form>

      {error && (
        <AdminNote
          tone="err"
          role="alert"
          action={
            <Button size="sm" onClick={load}>
              {t('app.retry')}
            </Button>
          }
        >
          {error}
        </AdminNote>
      )}

      {loading && !rows.length ? (
        <p className="gx-wait px-4 text-[13px] text-ui-text-3" role="status">
          {t('admin.loading')}
        </p>
      ) : rows.length === 0 ? (
        !error && (
          <div className="card">
            <EmptyState
              illustration="search"
              title={active ? t('adp.audit.noMatch') : t('admin.noLogs')}
              action={
                active && (
                  <Button
                    onClick={() => {
                      setQ('')
                      setFilters(EMPTY)
                    }}
                  >
                    {t('adp.audit.clear')}
                  </Button>
                )
              }
            />
          </div>
        )
      ) : (
        <AdminList>
          <table className="gx-admin-table" aria-busy={loading || undefined}>
            <caption className="sr-only">{t('admin.auditLogs')}</caption>
            <thead>
              <tr>
                <th scope="col" className="w-44">
                  {t('admin.date')}
                </th>
                <th scope="col">{t('admin.action')}</th>
                <th scope="col" className="w-[27%]">
                  {t('admin.actor')}
                </th>
                <th scope="col" className="w-[17%]">
                  {t('admin.user')}
                </th>
                <th scope="col" className="w-36">
                  {t('admin.ip')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => {
                const isOpen = openRow === l.id
                const meta = !isOpen
                  ? []
                  : l.action === 'admin.user.update' && l.metadata
                    ? accountRows(l.metadata, t, lang)
                    : metadataRows(l.metadata).map((m) => ({
                        key: m.key,
                        raw: m.value,
                        ...displayRow(m, t, lang),
                      }))
                return (
                  <Fragment key={l.id}>
                    <tr>
                      <td className="whitespace-nowrap tabular-nums text-ui-text-2">
                        {formatDateTime(l.createdAt)}
                      </td>
                      <td className="text-ui-text">
                        <button
                          type="button"
                          className="ui-focus flex items-center gap-2 rounded text-left hover:underline"
                          aria-expanded={isOpen}
                          aria-label={t('eke.audit.details', { action: rowTitle(l, t) })}
                          title={l.action}
                          onClick={() => setOpenRow(isOpen ? null : l.id)}
                          data-testid="audit-row-toggle"
                        >
                          <span aria-hidden="true" className="shrink-0 text-ui-text-3">
                            <Mark>{isOpen ? '▾' : '▸'}</Mark>
                          </span>
                          {rowTitle(l, t)}
                        </button>
                      </td>
                      <td className="text-ui-text-2">{actorOf(l)}</td>
                      <td className="text-ui-text-2">
                        {l.targetUsername || l.metadata?.username || '—'}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-ui-text-2">
                        {l.ip || '—'}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr data-detail="">
                        <td colSpan={5} data-testid="audit-row-detail">
                          <dl className="grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-6 gap-y-1 py-2">
                            <dt className="text-ui-text-3">
                              {lang === 'en' ? 'Event code' : 'Olay kodu'}
                            </dt>
                            <dd className="text-ui-text">{l.action}</dd>
                            {meta.map(({ key, label, value, raw }) => (
                              <Fragment key={key}>
                                <dt className="text-ui-text-3" title={key}>
                                  {label}
                                </dt>
                                <dd
                                  className="break-words text-ui-text"
                                  title={raw !== value ? raw : undefined}
                                >
                                  {value}
                                </dd>
                              </Fragment>
                            ))}
                          </dl>
                          {meta.length === 0 && (
                            <p className="pb-2 text-ui-text-3">{t('eke.audit.noMeta')}</p>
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
            <div className="flex h-11 items-center justify-center border-t border-ui-line">
              <Button
                variant="ghost"
                onClick={loadMore}
                loading={more}
                disabled={loading}
                data-testid="audit-more"
              >
                {t('adp.audit.more')}
              </Button>
            </div>
          )}
        </AdminList>
      )}
    </div>
  )
}
