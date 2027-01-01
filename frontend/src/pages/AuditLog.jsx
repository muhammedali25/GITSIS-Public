// ============================================================================
//  AuditLog.jsx  —  Degisiklik Tarihcesi (Audit Log) sayfasi.
//  Tum mutasyonlar: kim, ne zaman, hangi alan, eski -> yeni deger.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import useLoadMoreSentinel from '../hooks/useLoadMoreSentinel.js'
import { useLang } from '../context/LanguageContext.jsx'
import {
  formatDateTime,
  humanizeIds,
  normalizePage,
  stripHtml,
  withoutOperationIds,
} from '../utils/format.js'
import * as data from '../services/dataService.js'
import { saveBlob } from '../utils/download.js'
import { errorText } from '../utils/errors.js'
import { componentKeyOf } from '../utils/permissions.js'
import { groupAudit } from '../utils/auditGroups.js'
import { IconChevron, IconHistory } from '../components/common/Icons.jsx'
import FilterFoldButton, { useFilterFold } from '../components/common/FilterFold.jsx'
import LoadError from '../components/common/LoadError.jsx'
import HeadSlot from '../components/common/HeadSlot.jsx'
import { TABLE, TD, TH } from '../components/common/pageClasses.js'
import { Button, EmptyState, Input, Menu, Select, SkeletonRows } from '../components/ui/index.js'
import { fieldLabel, rawFieldName } from '../components/baselines/baselineUtils.js'
import {
  actionLabel,
  auditSentence,
  auditText,
  auditValueLabel,
  counted,
  fixedReason,
  isItemRefField,
  splitBatch,
  withoutKeys,
} from '../utils/serverText.js'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'

// Veriyi GERCEKTEN silen tum action turleri: yalniz bunlar renkle yazilir
// ve gerekce (reason) alani bunlarda anlamlidir.
const DELETE_ACTIONS = [
  'DELETE',
  'UNLINK',
  'ATTRIBUTE_DELETE',
  'ROLE_DELETE',
  'FIELD_DELETE',
  'PERSONNEL_DELETE',
  'SNAPSHOT_DELETE',
  'NODE_DELETE',
  'NODE_ITEM_TRASHED',
]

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
  'NODE_ADD',
  'NODE_MOVE',
  'NODE_RESTORE',
  'DOCUMENT_CREATE',
  'DOCTYPE_CREATE',
  'PROJECT_CREATE',
  'DOCUMENT_UPLOAD',
  'DOCUMENT_UPDATE',
  'MEMBER_ADD',
  'MEMBER_REMOVE',
]
const ACTIONS = ['CREATE', 'UPDATE', 'LINK', ...DELETE_ACTIONS, ...OTHER_ACTIONS]

// Yer ve sıra anahtarları, dosya biçimi ve sistemin iç kaydı: cümle zaten söyler, satırı yazılmaz.
const INTERNAL_FIELD =
  /^(?:parentNodeId|sortKey|suspectDirection|suspectCauses|impactAnalysis|(?:history-)?(?:docx|xlsx|pdf|html|csv|json|zip|reqif|png))$/
const HASH = /\b(?:sha(?:1|256|384|512):)?[a-f0-9]{32,128}\b/gi
const technical = (text) => /<\/?[a-z][^>]*>|&(?:nbsp|amp|lt|gt|quot|#\d+);/i.test(text)
const plain = (value) => {
  const raw = String(value ?? '')
  return (technical(raw) ? stripHtml(raw) : raw).replace(HASH, '…')
}

function auditField(field, entityType, t, lang) {
  if (field === 'documents') return t('spec.group.documents')
  if (field === 'text') return t('bl.field.text')
  if (field === 'stockNumber') return t('ptp.f.stockNo')
  if (field === 'partNo') return t('tpl.col.partNo')
  if (field === 'roleKey') return t('review.access.role')
  if (/hash$/i.test(field)) return lang === 'en' ? 'Content fingerprint' : 'İçerik özeti'
  return fieldLabel(field, t, entityType)
}

function auditFields(fields, entityType, t, lang) {
  return fields
    .split(',')
    .map((field) => auditField(field.trim(), entityType, t, lang))
    .join(', ')
}

/** "Diğer alan" yazılan alanların ham adları, ipucu için. Yoksa ipucu da yoktur. */
const rawFields = (fields, entityType) =>
  fields
    .split(',')
    .map((field) => (/hash$/i.test(field) ? '' : rawFieldName(field.trim(), entityType)))
    .filter(Boolean)
    .join(', ') || undefined

// Match the action and the generated message shape. Never run translations on
// a name, title, filename, free-form reason or arbitrary historical text.
function auditDescription(row, t, lang) {
  const sentence = auditSentence(row, t, lang)
  if (sentence) return sentence
  const split = splitBatch(row.message)
  const message = split.message && withoutKeys(split.message, row.action)
  const text = recordedText({ ...row, message }, t, lang)
  // İngilizce karşılığı olmayan kayıtta Türkçe cümle yerine işlemin adı ve kaydın kodu yazılır.
  if (lang === 'en' && message && text === message)
    return [actionLabel(row.displayAction || row.action, t), row.textId].filter(Boolean).join(' · ')
  return text
}

function recordedText({ action, entityType, field, message }, t, lang) {
  if (typeof message !== 'string') return message
  // Only translate the generated prefix. The quoted heading and item code are user data.
  if (action === 'NODE_ADD' || action === 'NODE_UPDATE') {
    return message.replace(
      /^(?:Dokümana eklendi|Belgeye eklendi|Doküman düğümü güncellendi) (\([^)]+\)): (text|baslik|heading|requirement|clause|testItem)(?=[ .]|$)/,
      (_, code, kind) => {
        const label = t(`spec.kind.${kind === 'baslik' ? 'heading' : kind}`)
        return `${actionLabel(action, t)} ${code}: ${label}`
      },
    )
  }
  if (action === 'UPDATE' || action === 'DOCUMENT_UPDATE') {
    const update = /^(Doküman|Proje|Gereksinim|Sözlük terimi) güncellendi \(([\w., ]+)\): /.exec(
      message,
    )
    if (update) {
      const names = {
        Doküman: 'Document',
        Proje: 'Project',
        Gereksinim: 'Requirement',
        'Sözlük terimi': 'Glossary term',
      }
      const title = lang === 'en' ? names[update[1]] + ' updated' : update[1] + ' güncellendi'
      return `${title} (${auditFields(update[2], entityType, t, lang)}): ${message.slice(update[0].length)}`
    }
  }
  if (lang === 'en') {
    const label = actionLabel(action, t)
    switch (action) {
      case 'PROJECT_CREATE':
        return message.replace(
          /^Proje oluşturuldu: (".*") \(kod öneki ([^()]+)\)(?: ve proje şablonu: (.*?))?(?:; madde tipi önekleri: (.*?))?(?:; doküman adları: (.*))?\.$/,
          (_, name, prefix, template, prefixes, documents) =>
            `${label}: ${name} (code prefix ${prefix})` +
            (template ? ` and project template: ${template}` : '') +
            (prefixes ? `; item type prefixes: ${prefixes}` : '') +
            (documents ? `; document names: ${documents}` : '') +
            '.',
        )
      case 'DOCTYPE_CREATE':
        return message.replace(/^Doküman tipi eklendi( \(dokümana özel\))?: /, (_, dedicated) =>
          dedicated ? `${label} (document-specific): ` : `${label}: `,
        )
      case 'DOCTYPE_UPDATE':
        return message.replace(/^Doküman tipi güncellendi: /, `${label}: `)
      case 'DOCTYPE_DELETE':
        return message.replace(/^Doküman tipi silindi: /, `${label}: `)
      case 'DOCUMENT_CREATE':
        return message.replace(/^Doküman oluşturuldu: /, `${label}: `)
      case 'DOCUMENT_UPLOAD':
        if (message === 'Diyagram görseli yüklendi.') return 'Diagram image uploaded.'
        return message.replace(
          /^Dosya yüklendi: (".*") \((\d+) bayt\)\.$/,
          'File uploaded: $1 ($2 bytes).',
        )
      case 'DOCUMENT_DOWNLOAD':
        return message.replace(/^Dosya indirildi: /, 'File downloaded: ')
      case 'DOCUMENT_UPDATE':
        if (message.startsWith('Dosyanın gizlilik etiketi değişti: '))
          return message.replace(
            /^Dosyanın gizlilik etiketi değişti: /,
            'File classification changed: ',
          )
        break
      case 'MEMBER_ADD':
        return message
          .replace(
            /^Üye eklendi: (".*") \(proje lideri ve projeyi oluşturan kullanıcı\)\.$/,
            '$1 added as project lead and project creator.',
          )
          .replace(/^Üye eklendi: (".*") — rol /, 'Member added: $1 — role ')
      case 'MEMBER_ROLE_CHANGE':
        return message.replace(/^Üye rolü değişti: /, `${label}: `)
      case 'MEMBER_REMOVE':
        return message.replace(/^Üye çıkarıldı: (".*") \(rol /, 'Member removed: $1 (role ')
      case 'CREATE':
        if (entityType === 'component')
          return message.replace(/^Bileşen oluşturuldu: /, 'Component created: ')
        if (entityType === 'glossary')
          return message.replace(/^Sözlük terimi eklendi: /, 'Glossary term added: ')
        if (entityType === 'requirement')
          return message.replace(
            /^Yeni gereksinim: (".*") (\([^()]+\))(?: — (doküman |kaynak: )(.*))?\.$/,
            (_, title, type, source, name) =>
              `New requirement: ${title} ${type}` +
              (source ? ` — ${source === 'doküman ' ? 'document ' : 'source: '}${name}` : '') +
              '.',
          )
        break
      case 'UPDATE':
        if (entityType === 'component' && message.startsWith('Bileşen güncellendi: '))
          return message.replace(/^Bileşen güncellendi: /, 'Component updated: ')
        break
    }
    if (field === 'partNo' || action === 'PARTNO_ASSIGN' || action === 'PARTNO_CHANGE')
      return message
        .replace(/^Parça No atandı: /, 'Part number assigned: ')
        .replace(/^Parça No değişti: /, 'Part number changed: ')
  }
  return auditText(message, t, lang)
}

/** Kaydın açılabildiği yer: [sayfa, arama] ya da null (silinmiş, bu projede yüklü olmayan kayıt). */
function recordTarget(row, items) {
  if (row.entityType === 'spec-document' && row.entityId && row.action !== 'DELETE')
    return ['spec-document', `?doc=${row.entityId}`]
  const item = items.get(row.entityId)
  const page = item && componentKeyOf(item.kind, item.type)
  return page && page !== 'unknown-item-type' ? [page, `?item=${row.entityId}`] : null
}

function AuditRow({ entry: e, more = false, labels, target, onNavigate, t, lang }) {
  const action = e.displayAction || e.action
  const code = humanizeIds(e.textId, labels)
  const reason = e.reason
    ? humanizeIds(fixedReason(e.reason, t), labels)
    : action === 'NODE_DELETE' && t('audit.deletedInDraft')
  return (
    <tr data-more={more || undefined}>
      <td className={`whitespace-nowrap tabular-nums ${TD}`}>
        <time dateTime={e.createdAt}>{formatDateTime(e.createdAt)}</time>
      </td>
      <td className={TD}>{resolveActorRow(e, labels, t('audit.actorDeleted'))}</td>
      <td className={`${TD} ${DELETE_ACTIONS.includes(action) ? 'text-ui-err' : ''}`}>
        {actionLabel(action, t)}
      </td>
      <td className={TD}>
        {code && target && onNavigate ? (
          <button
            type="button"
            className="ui-focus rounded text-left font-mono text-ui-accent-soft-fg underline-offset-2 hover:underline"
            aria-label={t('audit.openRecord', { code })}
            onClick={() => onNavigate(...target)}
          >
            {code}
          </button>
        ) : code ? (
          <span className="font-mono">{code}</span>
        ) : (
          '—'
        )}
      </td>
      <td className={TD}>
        <div className="text-ui-text">
          {humanizeIds(withoutOperationIds(plain(auditDescription(e, t, lang))), labels)}
        </div>
        {reason && (
          <div className="mt-1 whitespace-pre-wrap text-xs">
            {t('audit.reason')}: <span className="text-ui-text">{reason}</span>
          </div>
        )}
        <AuditChange entry={e} labels={labels} t={t} lang={lang} />
      </td>
    </tr>
  )
}

function AuditChange({ entry: e, labels, t, lang }) {
  if (!e.field || (!e.oldValue && !e.newValue)) return null
  const itemRef = isItemRefField(e.field)
  const raw = [e.oldValue, e.newValue].map((v) => String(v ?? ''))
  const showDetails = raw.some((v) => v.length > MAX_VAL || plain(v) !== v)
  const parsed = !itemRef && diffLines(e, labels)
  const lines = (
    parsed || [{ field: e.field, ...previewPair(e.oldValue, e.newValue, labels) }]
  ).filter((line) => !INTERNAL_FIELD.test(line.field) && !(line.oldV === '—' && line.newV === '—'))
  if (!lines.length && !showDetails) return null
  const en = lang === 'en'
  const value = (field, v) => {
    if (itemRef) return v
    if (field === 'roleKey' && /^[\w-]+$/.test(v)) {
      const key = `role.${v}`
      const translated = t(key)
      return translated === key ? v : translated
    }
    return auditValueLabel(e.entityType, field, v, t)
  }
  return (
    <div className="mt-1 space-y-1 text-xs" data-testid="audit-change">
      {lines.map(({ field, oldV, newV }) => (
        <div key={field}>
          {!itemRef && (
            <span className="mr-2" title={rawFields(field, e.entityType)}>
              {auditFields(field, e.entityType, t, lang)}
              {parsed ? ':' : ''}
            </span>
          )}
          {oldV === newV && raw[0] !== raw[1] && showDetails ? (
            <span>{en ? 'Changed · see details' : 'Değişti · ayrıntılara bakın'}</span>
          ) : (
            <>
              <span>
                <span className="sr-only">{en ? 'Before' : 'Önce'} </span>
                <span>{value(field, oldV)}</span>
              </span>
              <span aria-hidden="true" className="mx-2">
                →
              </span>
              <span className="text-ui-text">
                <span className="sr-only">{en ? 'After' : 'Sonra'} </span>
                <span>{value(field, newV)}</span>
              </span>
            </>
          )}
        </div>
      ))}
      {showDetails && (
        <details className="group">
          <summary className="ui-focus -mb-[3px] -ml-1 -mt-1 flex w-fit cursor-pointer list-none items-center gap-1 rounded hover:text-ui-text">
            <IconChevron size={12} className="group-open:rotate-90" />
            {en ? 'Recorded values' : 'Kayıtlı değerler'}
          </summary>
          {raw.map((v, i) => (
            <div key={i} className="mt-2">
              {(en ? ['Before', 'After'] : ['Önce', 'Sonra'])[i]}
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-ui-surface-2 p-2 text-xs text-ui-text">
                {v || '—'}
              </pre>
            </div>
          ))}
        </details>
      )}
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

function previewText(v, labels) {
  const raw = v == null || v === '' ? '—' : typeof v === 'string' ? v : JSON.stringify(v)
  return humanizeIds(plain(raw), labels) || '—'
}

// For long paragraphs, keep the first actual change inside the preview.
function previewPair(before, after, labels) {
  const a = previewText(before, labels)
  const b = previewText(after, labels)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const start = i >= MAX_VAL && a !== b ? i - 22 : 0
  const clip = (s) =>
    (start ? '…' : '') + s.slice(start, start + MAX_VAL) + (s.length > start + MAX_VAL ? '…' : '')
  return { oldV: clip(a), newV: clip(b) }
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
    ...previewPair(oldO?.[k], newO?.[k], labels),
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

// The native date hint follows the browser locale even when the UI is Turkish.
// Keep the calendar and the ISO query, but show and accept local day-first text.
function AuditDate({ label, testId, day, setDay, onDraft, min, max }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const [draft, setDraft] = useState(null)
  const [invalid, setInvalid] = useState(false)
  const hint = en ? 'dd/mm/yyyy' : 'gg.aa.yyyy'
  const display = day
    .split('-')
    .reverse()
    .join(en ? '/' : '.')
  function keepDraft(text) {
    setDraft(text)
    onDraft(text !== null)
  }
  function change(input) {
    const iso = input.replace(/^(\d{2})[./](\d{2})[./](\d{4})$/, '$3-$2-$1')
    const date = new Date(iso)
    const valid =
      /^\d{4}-\d{2}-\d{2}$/.test(iso) &&
      Number.isFinite(+date) &&
      date.toISOString().slice(0, 10) === iso &&
      (!min || iso >= min) &&
      (!max || iso <= max)
    keepDraft(input && !valid ? input : null)
    setInvalid(Boolean(input && !valid && input.length >= 10))
    if (!input || valid) setDay(iso)
  }
  return (
    <div className="relative min-w-0 sm:flex-[0_1_7.25rem]">
      <Input
        type="text"
        lang={en ? 'en-GB' : 'tr-TR'}
        aria-label={label}
        title={label}
        placeholder={hint}
        value={draft ?? display}
        aria-invalid={invalid}
        maxLength={10}
        className="!pr-8 tabular-nums"
        onChange={(event) => change(event.target.value)}
        onBlur={() => setInvalid(draft !== null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            keepDraft(null)
            setInvalid(false)
          }
        }}
        data-testid={testId}
      />
      <input
        type="date"
        lang={en ? 'en-GB' : 'tr-TR'}
        aria-label={label + (en ? ' · Calendar' : ' · Takvim')}
        title={label}
        min={min || undefined}
        max={max || undefined}
        value={day}
        onChange={(event) => change(event.target.value)}
        className="ui-focus absolute right-1 top-4 h-7 w-7 -translate-y-1/2 cursor-pointer rounded bg-transparent px-1 [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-datetime-edit]:hidden"
      />
      {invalid && (
        <p role="alert" className="mt-1 text-xs text-ui-err">
          {en ? 'Check date range' : 'Tarih aralığını kontrol edin'} ({hint})
        </p>
      )}
    </div>
  )
}

export default function AuditLogPage({ onNavigate }) {
  const { assignees, projectId, requirements, testCases, glossary, components } = useApp()
  const { t, lang } = useLang()
  const [q, setQ] = useState('')
  const [qApplied, setQApplied] = useState('')
  const [action, setAction] = useState('')
  const [entityType, setEntityType] = useState('')
  const [actorId, setActorId] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [dateReset, setDateReset] = useState(0)
  const [drafts, setDrafts] = useState({ from: false, to: false })
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(null)
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [exportMsg, setExportMsg] = useState(null) // { kind: 'error' | 'info', text }
  const [exporting, setExporting] = useState('')
  const [openGroups, setOpenGroups] = useState(() => new Set())
  const fold = useFilterFold()
  const epoch = useRef(0)

  const clearFilters = () => {
    setQ('')
    setQApplied('')
    setAction('')
    setEntityType('')
    setActorId('')
    setFromDay('')
    setToDay('')
    // A partial or invalid date is kept locally until it can be submitted.
    setDateReset((n) => n + 1)
    setDrafts({ from: false, to: false })
  }

  // Server filtering uses the same effective action as the row badge.
  // Keep the selection even when the current filter returns no matches.
  const actions = useMemo(() => {
    const options = new Set(ACTIONS)
    if (action) options.add(action)
    for (const row of rows) {
      const code = row.displayAction || row.action
      if (code) options.add(code)
    }
    return [...options]
  }, [rows, action])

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

  // Kaydın bağlantısı yalnız uygulamada yüklü maddeye verilir. Silinen madde bağlantısız kalır.
  const items = useMemo(() => {
    const m = new Map()
    for (const [kind, list] of [
      ['requirement', requirements],
      ['test', testCases],
    ])
      for (const r of list || []) if (r?.id) m.set(r.id, { kind, type: r.type })
    return m
  }, [requirements, testCases])
  const groups = useMemo(() => groupAudit(rows), [rows])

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
    setError(null)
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
      setError(e)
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
    setError(null)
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
      if (my === epoch.current) setError(e)
    } finally {
      setLoadingMore(false)
    }
  }

  // Sona gelince sonraki sayfa kendiliğinden yüklenir (düğme yedek); hata varsa yeniden denemez.
  const sentinelRef = useLoadMoreSentinel(
    loadMore,
    Boolean(nextCursor) && !loading && !loadingMore && !error,
  )

  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const doExport = async (format) => {
    setExportMsg(null)
    setExporting(format)
    try {
      const { blob, filename } = await data.exportAudit(projectId, format, {
        ...filterParams,
        lang,
      })
      saveBlob(blob, filename)
      fireDownloaded()
    } catch (e) {
      setExportMsg(
        e?.status === 404
          ? { kind: 'info', text: t('audit.exportUnavailable') }
          : { kind: 'error', text: errorText(e, t, t('audit.exportFailed')) },
      )
    } finally {
      setExporting('')
    }
  }

  const shownCount = rows.length
  const totalLabel = total != null && total > shownCount ? ` / ${total}` : ''
  const activeFilters = [action, entityType, actorId, fromDay, toDay].filter(Boolean).length
  const filtered = activeFilters > 0 || q !== '' || drafts.from || drafts.to

  return (
    <div className="space-y-3">
      <HeadSlot>
        <span className="text-[13px] tabular-nums text-ui-text-2 max-sm:sr-only" aria-live="polite">
          {!loading && (rows.length > 0 || !error) && (
            <>
              <span data-testid="audit-count">
                {shownCount}
                {totalLabel}
              </span>{' '}
              {t('audit.recordsSuffix')}
            </>
          )}
        </span>
        {filtered && (
          <Button variant="ghost" onClick={clearFilters} data-testid="audit-clear">
            {t('docHistory.clear')}
          </Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <FilterFoldButton fold={fold} count={activeFilters} />
          <Menu
            label={t('audit.export')}
            tooltip={false}
            trigger={
              <>
                <OutcomeIcon an="indir" signal={downloaded} />
                {t('audit.export')}
              </>
            }
            triggerClassName="btn-secondary"
            buttonProps={{
              'data-testid': 'audit-export',
              'data-icon-only': '',
              disabled: Boolean(exporting),
            }}
            items={[
              ['xlsx', t('audit.export.xlsx')],
              ['csv', t('audit.export.raw', { format: 'CSV' })],
              ['jsonl', t('audit.export.raw', { format: 'JSONL' })],
            ].map(([format, label]) => ({
              key: format,
              label,
              separatorBefore: format === 'csv',
              testId: `audit-export-${format}`,
              onSelect: () => doExport(format),
            }))}
          />
        </div>
      </HeadSlot>

      {/* Sunucu tarafı süzgeçleri: dar ekranda arama görünür, öbür alanlar düğmenin arkasındadır. */}
      <div
        role="search"
        aria-label={t('audit.filtersLabel')}
        className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap"
      >
        <Input
          type="search"
          aria-label={t('audit.searchPh')}
          className="min-w-0 max-sm:col-span-2 sm:flex-[3_1_12rem]"
          placeholder={lang === 'en' ? 'Message, code or reason' : 'Mesaj, kod veya gerekçe'}
          maxLength={500}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="audit-search"
        />
        <div id={fold.id} className={`contents ${fold.className}`}>
          <Select
            aria-label={t('audit.allActions')}
            className="min-w-0 sm:flex-[1_1_9rem]"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            data-testid="audit-action"
          >
            <option value="">{t('audit.allActions')}</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {actionLabel(a, t)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t('audit.allEntities')}
            className="min-w-0 sm:flex-[1_1_9rem]"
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
          </Select>
          <Select
            aria-label={t('eke.audit.allUsers')}
            className="min-w-0 sm:flex-[1_1_9rem]"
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
          </Select>
          <AuditDate
            key={`from-${dateReset}`}
            label={t('eke.audit.from')}
            testId="audit-from"
            day={fromDay}
            max={toDay}
            setDay={setFromDay}
            onDraft={(on) => setDrafts((d) => ({ ...d, from: on }))}
          />
          <AuditDate
            key={`to-${dateReset}`}
            label={t('eke.audit.to')}
            testId="audit-to"
            day={toDay}
            min={fromDay}
            setDay={setToDay}
            onDraft={(on) => setDrafts((d) => ({ ...d, to: on }))}
          />
        </div>
      </div>

      {exportMsg && (
        <p
          role={exportMsg.kind === 'error' ? 'alert' : 'status'}
          data-testid="audit-export-msg"
          className={
            'rounded-xl border px-4 py-3 text-[13px] ' +
            (exportMsg.kind === 'error'
              ? 'border-ui-err/40 bg-ui-err-bg text-ui-err'
              : 'border-ui-line bg-ui-surface-2 text-ui-text')
          }
        >
          {exportMsg.text}
        </p>
      )}

      {/* Zaman cizelgesi tablosu */}
      <div className="card overflow-hidden">
        {loading ? (
          <div data-testid="audit-loading">
            <SkeletonRows label={t('trash.loading')} />
          </div>
        ) : error && rows.length === 0 ? (
          <LoadError
            error={error}
            title={t('eksikD.err.load')}
            onRetry={loadFirst}
            testId="audit-error"
          />
        ) : rows.length === 0 ? (
          <EmptyState icon={<IconHistory size={32} />} title={t('audit.noMatch')} />
        ) : (
          <div className="relative overflow-x-auto">
            <table className={`min-w-[52rem] table-fixed [overflow-wrap:anywhere] ${TABLE}`}>
              <thead className="border-b border-ui-line text-xs">
                <tr className="h-9">
                  {[
                    ['datetime', 'w-40'],
                    ['user', 'w-[18%]'],
                    ['action', 'w-[15%]'],
                    ['object', 'w-[15%]'],
                    ['detail', ''],
                  ].map(([key, width]) => (
                    <th key={key} scope="col" className={`${TH} ${width}`}>
                      {t(`audit.th.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {groups.map(({ row, more }) => {
                  const cells = (e, below) => (
                    <AuditRow
                      key={e.id}
                      entry={e}
                      more={below}
                      labels={labels}
                      target={recordTarget(e, items)}
                      onNavigate={onNavigate}
                      t={t}
                      lang={lang}
                    />
                  )
                  const open = openGroups.has(row.id)
                  return [
                    cells(row),
                    more.length > 0 && (
                      <tr key={`${row.id}-more`}>
                        <td colSpan={5} className="px-4 py-1.5">
                          <button
                            type="button"
                            className="ui-focus min-h-8 rounded underline-offset-2 hover:text-ui-text hover:underline"
                            aria-expanded={open}
                            data-testid="audit-same-operation"
                            onClick={() =>
                              setOpenGroups((cur) => {
                                const next = new Set(cur)
                                if (!next.delete(row.id)) next.add(row.id)
                                return next
                              })
                            }
                          >
                            {counted(t, 'audit.sameOperation', more.length)}
                          </button>
                        </td>
                      </tr>
                    ),
                    ...(open ? more.map((e) => cells(e, true)) : []),
                  ]
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && <LoadError error={error} testId="audit-error" />}
        {nextCursor && !loading && (
          <div className="border-t border-ui-line px-4 py-3 text-center">
            <div
              ref={sentinelRef}
              aria-hidden="true"
              data-testid="audit-sentinel"
              className="h-px"
            />
            <Button data-testid="audit-show-more" disabled={loadingMore} onClick={loadMore}>
              {loadingMore
                ? t('trash.loading')
                : total != null
                  ? t('audit.showMore', { n: Math.min(AUDIT_PAGE, total - shownCount), total })
                  : t('audit.showMoreNoTotal')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
