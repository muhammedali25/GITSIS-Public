import { useContext, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { ClassificationProject } from '../../../context/documentClassification.js'
import { hasReportPeriod, TDK_BY_CONTENT } from '../../../services/wordCoverService.js'
import NewDocumentPurpose, { periodMessage } from '../../spec/NewDocumentPurpose.jsx'
import { Field, Input, Select } from '../../ui/index.js'
import { commitPlan } from '../chainUtils.js'
import { FrontKind } from './FrontMatterNotice.jsx'

const normalize = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')

// Keep this comparison in sync with compatibilityAnalysis.matchSections.
const headingKey = (s) => normalize(s).replace(/[İIı]/g, 'i').toLowerCase()

// Match the heading actually written by the server. Numbering, partial matches
// and a title inferred from body text are never section identifiers.
export function headingPreview(sections, language, candidates, overrides = {}) {
  const headings = []
  for (const [index, c] of candidates.entries()) {
    if ((c.decision || c.classification) !== 'heading') continue
    const label = normalize(c.explicitTitle ? c.title : c.text)
    headings.push({
      id: c.id,
      label,
      index: c.seq ?? index + 1,
      number: c.fullClauseNo || c.clauseNo,
    })
  }
  const rows = sections.map((s) => ({ key: s.key, depth: s.depth, label: s[language] }))
  const byTitle = new Map()
  for (const s of sections) {
    for (const title of new Set([headingKey(s.tr), headingKey(s.en)])) {
      if (!title) continue
      if (!byTitle.has(title)) byTitle.set(title, [])
      byTitle.get(title).push(s.key)
    }
  }
  const matches = new Map()
  for (const h of headings) {
    const keys = byTitle.get(headingKey(h.label)) ?? []
    for (const key of keys) {
      matches.set(key, keys.length === 1 && !matches.has(key) ? h.id : null)
    }
  }
  const ids = new Set(headings.map((h) => h.id))
  const reserved = new Set(rows.map((s) => overrides[s.key]).filter(Boolean))
  const assigned = new Set()
  const mapping = Object.fromEntries(
    rows.map((s) => {
      const manual = Object.hasOwn(overrides, s.key)
      const id = manual ? overrides[s.key] : matches.get(s.key)
      if (!id || !ids.has(id) || assigned.has(id) || (!manual && reserved.has(id)))
        return [s.key, null]
      assigned.add(id)
      return [s.key, id]
    }),
  )
  return {
    rows,
    headings,
    mapping,
    assigned,
    unmatched: headings.filter((h) => !assigned.has(h.id)),
    empty: rows.filter((s) => !mapping[s.key]),
  }
}

function usableCatalog(options, tad) {
  if (!Array.isArray(options?.catalog)) return []
  return options.catalog.filter((p) => {
    if (
      !p ||
      !Array.isArray(TDK_BY_CONTENT[p.content]) ||
      !TDK_BY_CONTENT[p.content].includes(p.key)
    )
      return false
    if (tad ? p.key !== 'tdk21' : !['requirement', 'structured'].includes(p.content)) return false
    return (
      Array.isArray(p.sections) &&
      p.sections.every((s) => s?.key && s.tr && s.en) &&
      new Set(p.sections.map((s) => s.key)).size === p.sections.length
    )
  })
}

export function useImportPurpose({ fresh, initialPurpose, revision, tad, sgd, lang, candidates }) {
  const options = !revision && fresh?.purposeOptions
  const catalog = useMemo(() => usableCatalog(options, tad), [options, tad])
  const [choice, setChoice] = useState(null)
  const [overrides, setOverrides] = useState({})
  const initial = choice ?? initialPurpose
  const sourceLanguage = tad && candidates[0]?.tad?.outline?.language
  const value = {
    content: tad ? 'test' : initial?.content || 'requirement',
    key: tad ? 'tdk21' : initial?.key || '',
    language: tad && !initial?.key ? sourceLanguage || 'tr' : initial?.language || lang,
    period: initial?.period ?? { periodStart: '', periodEnd: '' },
  }
  const item = catalog.find((p) => p.key === value.key && p.content === value.content)
  const active = !!fresh && !revision
  // Genel doküman: şablonu, kapağı ve bölüm eşlemesi yoktur. İçerik başlık ve metin olarak alınır.
  const general = active && !tad && value.key === 'general'
  const incompatible =
    active &&
    (tad
      ? !!initial && (initial.content !== 'test' || (!!initial.key && initial.key !== 'tdk21'))
      : initial?.content === 'test')
  const unavailable =
    active &&
    !incompatible &&
    !tad &&
    !general &&
    (!['structured', 'requirement'].includes(value.content) ||
      (!!value.key && !item) ||
      (value.content === 'structured' && !catalog.some((p) => p.content === 'structured')))
  const structured = active && (general || value.content === 'structured')
  const periodError = item?.key === 'tdk38' && !hasReportPeriod(value.period)
  const invalid =
    incompatible ||
    unavailable ||
    (structured && !item && !general) ||
    periodError ||
    (!!item && !['tr', 'en'].includes(value.language))
  const preview = useMemo(
    () =>
      item && !tad ? headingPreview(item.sections, value.language, candidates, overrides) : null,
    [item, tad, value.language, candidates, overrides],
  )
  // A TAD already has a native outline. Keep its inferred language and legacy
  // payload until the user explicitly chooses a language or a purpose upstream.
  const fields = {}
  if (general) fields.purposeKey = 'general'
  else if (active && item && !invalid && (!tad || initial?.key === 'tdk21')) {
    fields.purposeKey = item.key
    fields.purposeLanguage = value.language
    if (item.key === 'tdk38') fields.purposePeriod = value.period
    if (preview) fields.purposeMapping = preview.mapping
  }
  const hint = options?.suggestion ?? (sgd ? { key: 'tdk15', reason: 'sgd' } : null)
  const suggestion = !tad && hint && catalog.find((p) => p.key === hint.key)
  function change(next) {
    if (next.key !== value.key) setOverrides({})
    setChoice(next)
  }
  return {
    value,
    catalog,
    fields,
    general,
    structured,
    periodError,
    invalid,
    incompatible,
    unavailable,
    suggestion,
    reason: hint?.reason,
    preview,
    change,
    setOverrides,
    visible: active && (catalog.length > 0 || tad || incompatible || unavailable),
  }
}

function sourceLabel(h) {
  return ['#' + h.index, h.number, h.label].filter(Boolean).join(' · ')
}

function Mapping({ preview, onChange, skipped, en }) {
  const { headings, rows, mapping, assigned, empty, unmatched } = preview
  const [editing, setEditing] = useState(false)
  return (
    <div className="space-y-2 text-[13px]" data-testid="purpose-preview">
      <h3 className="font-semibold">{en ? 'Section preview' : 'Bölüm önizlemesi'}</h3>
      <p aria-live="polite">
        {en ? 'Matched' : 'Eşleşen'} {assigned.size} ·{' '}
        {en ? 'Unmatched headings' : 'Eşleşmeyen başlık'} {unmatched.length} ·{' '}
        {en ? 'Empty sections' : 'Boş bölüm'} {empty.length} · {en ? 'Skipped' : 'Atlanan'}{' '}
        {skipped}
      </p>
      <p className="text-xs text-ui-text-2">
        {en
          ? 'Only unique, exact Turkish or English titles match automatically. Assign duplicates manually. Unmatched headings stay in the document. Empty sections appear only in the Word template.'
          : 'Yalnızca birebir ve tekil Türkçe veya İngilizce başlıklar otomatik eşleşir. Yinelenenleri elle eşleyin. Eşleşmeyen başlıklar dokümanda kalır. Boş bölümler yalnızca Word şablonunda görünür.'}
      </p>
      {!!unmatched.length && (
        <details>
          <summary className="cursor-pointer text-ui-warn">
            {en ? 'Headings without a section' : 'Bölümle eşleşmeyen başlıklar'} ({unmatched.length}
            )
          </summary>
          <ul className="max-h-40 list-disc overflow-auto pl-5">
            {unmatched.map((h) => (
              <li key={h.id}>{sourceLabel(h)}</li>
            ))}
          </ul>
        </details>
      )}
      <button
        type="button"
        aria-expanded={editing}
        onClick={() => setEditing(!editing)}
        className="ui-focus font-medium text-ui-accent"
      >
        {en ? 'Review or edit section matches' : 'Bölüm eşleşmelerini incele veya düzelt'}
      </button>
      {editing && (
        <div className="mt-2 max-h-80 space-y-3 overflow-auto pr-2">
          <p className="text-xs text-ui-text-2">
            {en
              ? 'Clear an assignment before reusing its heading.'
              : 'Bir başlığı başka bölüme taşımak için önce eşleşmesini kaldırın.'}
          </p>
          {rows.map((s, i) => (
            <Field key={s.key} label={i + 1 + ' · ' + (s.depth > 1 ? '– ' : '') + s.label}>
              <Select
                data-testid={'purpose-section-' + s.key}
                value={mapping[s.key] ?? ''}
                onChange={(e) => onChange({ ...mapping, [s.key]: e.target.value || null })}
              >
                <option value="">{en ? 'Leave empty' : 'Boş bırak'}</option>
                {headings.map((h) => (
                  <option
                    key={h.id}
                    value={h.id}
                    disabled={assigned.has(h.id) && h.id !== mapping[s.key]}
                  >
                    {sourceLabel(h)}
                  </option>
                ))}
              </Select>
            </Field>
          ))}
        </div>
      )}
    </div>
  )
}

export function SkippedRows({ candidates, visible, undecided }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const kept = new Set(visible.map((c) => c.id))
  return (
    <details className="text-xs">
      <summary className="cursor-pointer font-medium text-ui-warn">
        {en ? 'Review skipped rows' : 'Atlanan satırları incele'}
      </summary>
      <ul className="max-h-40 list-disc overflow-auto break-words pl-5">
        {candidates.map((c, i) => {
          if (kept.has(c.id) && !commitPlan([c], undecided).skipped) return null
          if (c.frontKind) {
            return (
              <li key={c.id}>
                #{c.seq ?? i + 1} · <FrontKind kind={c.frontKind} />
              </li>
            )
          }
          const text =
            (c.explicitTitle && c.title) || c.text || c.title || c.fullClauseNo || c.clauseNo || ''
          return (
            <li key={c.id}>
              #{c.seq ?? i + 1} · {text.length > 120 ? text.slice(0, 120) + '…' : text}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

export default function ImportPurpose({
  model,
  tad,
  skipped,
  converted,
  onReviewChange,
  onBack,
  disabled,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const { value, catalog, suggestion, preview, incompatible, unavailable } = model
  if (!model.visible) return null
  const change = (next) => {
    onReviewChange()
    model.change(next)
  }
  const switchTo = (content, key = '') =>
    change({ ...value, content, key, period: { periodStart: '', periodEnd: '' } })
  if (incompatible || unavailable) {
    return (
      <div role="alert" className="space-y-2 text-sm text-ui-warn">
        <p>
          {incompatible
            ? en
              ? 'Return to review, then go back to the source step to change the test import mode.'
              : 'Test aktarımı türünü değiştirmek için önce incelemeye, ardından kaynak adımına dönün.'
            : en
              ? 'The selected purpose is unavailable for this draft.'
              : 'Seçilen amaç bu taslakta kullanılamıyor.'}
        </p>
        <button
          type="button"
          className="btn-secondary"
          onClick={incompatible ? onBack : () => switchTo('requirement')}
        >
          {incompatible
            ? en
              ? 'Return to review'
              : 'İncelemeye dön'
            : en
              ? 'Choose again'
              : 'Yeniden seç'}
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-3 text-[13px]" data-testid="import-purpose">
      {tad ? (
        <p>
          {en
            ? 'Test imports use TDK 21 only. To change the type, return to review and then to the source step.'
            : 'Test aktarımında yalnızca TDK 21 kullanılır. Türü değiştirmek için önce incelemeye, ardından kaynak adımına dönün.'}
        </p>
      ) : (
        <Field label={en ? 'Document content' : 'Doküman içeriği'}>
          <Select
            data-testid="import-purpose-content"
            value={model.general ? 'general' : value.content}
            onChange={(e) =>
              e.target.value === 'general'
                ? switchTo('structured', 'general')
                : switchTo(e.target.value)
            }
          >
            <option value="general">{t('hub.type.general')}</option>
            <option value="requirement">{en ? 'Requirements' : 'Gereksinimler'}</option>
            {catalog.some((p) => p.content === 'structured') && (
              <option value="structured">
                {en ? 'Structured document' : 'Yapılandırılmış doküman'}
              </option>
            )}
          </Select>
        </Field>
      )}
      {suggestion && suggestion.key !== value.key && (
        <div className="rounded-md bg-ui-info-bg p-2 text-ui-info">
          <p>
            {model.reason === 'sgd'
              ? en
                ? 'System requirements detected. Suggested template'
                : 'Sistem gereksinimleri algılandı. Önerilen şablon'
              : en
                ? 'Suggested from the source headings'
                : 'Kaynak başlıklarına göre önerilen şablon'}
            {' · '}
            {t(`tpl.source.${suggestion.key}`)}
          </p>
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => switchTo(suggestion.content, suggestion.key)}
          >
            {en ? 'Use suggestion' : 'Öneriyi kullan'}
          </button>
        </div>
      )}
      {!model.general && catalog.some((p) => p.content === value.content) && (
        <NewDocumentPurpose
          content={value.content}
          allowedKeys={tad ? ['tdk21'] : catalog.map((p) => p.key)}
          importing={!tad}
          allowGeneral={value.content === 'requirement'}
          value={value}
          onChange={change}
          disabled={disabled}
        />
      )}
      {model.periodError && (
        <p role="alert" className="text-ui-err">
          {periodMessage(lang, value.period)}
        </p>
      )}
      {model.structured && (!model.general || converted > 0) && (
        <p className="text-ui-warn" role="status">
          {en
            ? 'Only headings and text will be imported. Requirements converted to text'
            : 'Yalnızca başlık ve metin aktarılacak. Metne dönüşecek gereksinim sayısı'}{' '}
          {converted}.
        </p>
      )}
      {preview && (
        <Mapping
          preview={preview}
          skipped={skipped}
          en={en}
          onChange={(next) => {
            onReviewChange()
            model.setOverrides(next)
          }}
        />
      )}
    </div>
  )
}

const contracts = [
  ['contractName', 'Sözleşme adı', 'Contract name', 300],
  ['contractNumber', 'Sözleşme no', 'Contract number', 100],
  ['cdrl', 'SDİL / Çıktı no', 'CDRL / Deliverable no.', 100],
]

export function ContractFields({ values, onChange }) {
  const { lang } = useLang()
  const en = lang === 'en'
  return (
    <fieldset className="min-w-0 space-y-2 border-t border-ui-line pt-2">
      <legend className="pr-2 text-xs font-semibold">
        {en
          ? 'Contract details (optional for the draft)'
          : 'Sözleşme bilgileri (taslak için isteğe bağlı)'}
      </legend>
      {contracts.map(([key, tr, english, max]) => (
        <Field key={key} label={en ? english : tr}>
          <Input
            name={key}
            maxLength={max}
            value={values[key] ?? ''}
            onChange={(e) => onChange(key, e.target.value)}
          />
        </Field>
      ))}
    </fieldset>
  )
}

// Only single-line public metadata can be offered. Source signatures, dates,
// project names and approval decisions never become form fields.
function suggestionText(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  return /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(text) ? '' : text
}

export function DraftCover({ projectId, form, numbering, typed, suggestions, onEdit }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const project = useContext(ClassificationProject)
  const unknown = en ? 'Not yet specified' : 'Henüz belirtilmedi'
  const missing = en ? 'Missing' : 'Eksik'
  const pending = en ? 'Pending in draft' : 'Taslakta bekliyor'
  const numberLocked =
    numbering.fixed || numbering.busy || numbering.failed || numbering.status === 'loading'
  const contractPending =
    !typed &&
    contracts.some(([key]) => form.importCover[key]?.trim() || suggestionText(suggestions?.[key]))
  const fields = [
    ['title', en ? 'Name' : 'Ad', form.title.trim(), 300],
    ...(form.code.trim()
      ? [['code', en ? 'Document code' : 'Doküman kodu', form.code.trim()]]
      : []),
    [
      'documentNumber',
      en ? 'Document number' : 'Doküman no',
      numbering.body?.documentNumber,
      numbering.cms ? 11 : 120,
    ],
    ['project', en ? 'Project' : 'Proje', project?.id === projectId ? project.name : unknown],
    ['versionLabel', en ? 'Revision' : 'Revizyon', form.versionLabel.trim(), 40],
    ...(typed
      ? contracts.map(([key, tr, english, max]) => [
          key,
          en ? english : tr,
          form.importCover[key]?.trim(),
          max,
        ])
      : []),
    ['date', en ? 'Date' : 'Tarih', pending],
    ['author', en ? 'Prepared by' : 'Hazırlayan', unknown],
    ['approval', en ? 'Approval' : 'Onay', pending],
  ]
  return (
    <section className="space-y-2 border-t border-ui-line pt-2 text-xs" data-testid="draft-cover">
      <h3 className="font-semibold">{en ? 'Draft cover' : 'Taslak kapağı'}</h3>
      <dl className="space-y-2">
        {fields.map(([key, label, value, max]) => {
          const suggestion = max ? suggestionText(suggestions?.[key]) : ''
          const locked = key === 'documentNumber' && numberLocked
          const wrongNumber =
            key === 'documentNumber' &&
            numbering.cms &&
            (!/^EH-[A-Z0-9]{4}-[A-Z0-9]{3}$/i.test(suggestion) ||
              suggestion.toUpperCase().slice(3, 7) !== numbering.code)
          const editable = !!max || key === 'code'
          return (
            <div key={key} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
              <dt className="text-ui-text-2">{label}</dt>
              <dd className="text-right [overflow-wrap:anywhere]">
                <span className={!value ? 'text-ui-warn' : undefined}>{value || missing}</span>
                {editable && (
                  <button
                    type="button"
                    className="ui-focus ml-2 text-ui-accent underline"
                    aria-label={en ? 'Edit ' + label : label + ' alanına git'}
                    disabled={locked}
                    onClick={() => onEdit(key)}
                  >
                    {en ? 'Edit' : 'Düzenle'}
                  </button>
                )}
              </dd>
              {suggestion && suggestion !== value && (
                <dd className="col-span-2 mt-1 rounded bg-ui-info-bg p-2 text-ui-info [overflow-wrap:anywhere]">
                  {en ? 'Source suggestion' : 'Kaynak önerisi'} · <bdi>{suggestion}</bdi>{' '}
                  {suggestion.length > max || wrongNumber ? (
                    <span className="block">
                      {en
                        ? 'Check the format and enter it manually.'
                        : 'Biçimi kontrol edip elle girin.'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={en ? 'Use suggestion for ' + label : label + ' önerisini kullan'}
                      className="ui-focus font-semibold underline"
                      onClick={() => onEdit(key, suggestion)}
                    >
                      {en ? 'Use' : 'Kullan'}
                    </button>
                  )}
                </dd>
              )}
            </div>
          )
        })}
      </dl>
      {contractPending && (
        <p className="text-ui-warn">
          {en
            ? 'Choose a document purpose to review and save contract details.'
            : 'Sözleşme bilgilerini incelemek ve kaydetmek için doküman amacı seçin.'}
        </p>
      )}
      <p className="text-ui-text-2">
        {en
          ? 'You can complete missing cover details later. The source date and approvals are not transferred.'
          : 'Eksik kapak bilgilerini taslakta tamamlayabilirsiniz. Kaynak tarihi ve onayları aktarılmaz.'}
      </p>
    </section>
  )
}
