import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  IconAlert,
  IconArrowRight,
  IconCheckCircle,
  IconReview,
  IconLink,
  IconLock,
  IconRefresh,
  IconSearch,
} from '../components/common/Icons.jsx'
import { stageText } from '../components/spec/docStage.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  SearchInput,
  Select,
  SkeletonRows,
} from '../components/ui/index.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import useReadAccessScope from '../hooks/useReadAccessScope.js'
import useRefreshAfterImport from '../hooks/useRefreshAfterImport.js'
import {
  applyDocumentCompatibility,
  listDocumentCompatibility,
  previewDocumentCompatibility,
} from '../services/documentCompatibilityService.js'
import { withdrawRound } from '../services/documentApprovalService.js'
import { runSignedVote } from '../utils/signedVote.js'
import { specDocumentPath } from '../utils/routes.js'
import DocumentCompatibilityRehearsal from './DocumentCompatibilityRehearsal.jsx'
import './documentCompatibility.css'

// The API currently returns Turkish messages. Keep unknown messages intact and
// translate only exact server text, never document titles or heading content.
const messages = {
  'Açık onay turu var. Şablonu uygulamak için önce turu geri çekin.':
    'An approval round is open. Withdraw the round before applying a template.',
  'Onaylı sürüm korunur. Değişiklik için yeni taslak sürümü açın.':
    'Approved versions are protected. Open a new draft to make changes.',
  'Doküman işlemde veya kilitli. Süreci dokümandan inceleyin ve düzenlenebilir taslakla devam edin.':
    'This document is in progress or locked. Review its workflow and continue with an editable draft.',
  'Dokümanın amacı zaten belirlenmiş.': 'This document already has a purpose.',
  'Serbest metin özgün Word dosyasıyla kullanılır.': 'Free text uses the original Word file.',
  'Arşivdeki proje değiştirilemez.': 'Archived projects are read-only.',
  'Yalnızca süreç dışında kalan açık bir taslak dönüştürülebilir.':
    'Only an open draft outside the approval process can be converted.',
  'Önce bekleyen değişiklikler karara bağlanmalı.': 'Resolve pending changes first.',
  'Doküman boyutu güvenli önizleme sınırını aşıyor.':
    'This document exceeds the preview size limit.',
  'Gereksinimler ve testler aynı dokümanda. Uygun tek bir şablon yok.':
    'No single template fits this combination of requirements and tests.',
  'Bu içerik için uygun bir şablon belirlenemedi.':
    'No suitable template was found for this content.',
  'Önce bir doküman sahibi atanmalı.': 'Assign a document owner first.',
  'Yalnızca doküman sahibi onaylayabilir.': 'Only the document owner can confirm.',
  'Önceki şablona ait dolu alanlar var. Mevcut şablonu seçin veya Kapak Bilgileri’nde alanları inceleyin.':
    'Fields from the previous template have values. Select that template or review the fields in Cover details.',
  'Önce Kapak Bilgileri’nde TDK 38 rapor dönemini belirleyin.':
    'Set the TDK 38 reporting period in Cover details first.',
  'Kapak bilgileri başka bir dilde kayıtlı. Önce kayıtlı dili ve içeriği inceleyin.':
    'The cover is saved in another language. Review its language and content first.',
  'Kapak bilgileri için yetkiniz yok.': 'You do not have access to the cover details.',
  'Kapak bilgileri için veritabanı güncellemesi gerekiyor.':
    'Cover details require a database update.',
  'Kapak yalnızca düzenlenebilir taslakta değiştirilebilir.':
    'Only editable drafts allow cover changes.',
  'Şablon, dil veya başlık eşlemesi geçersiz.': 'Check the template, language and heading mapping.',
  'Doküman veya eşleme değişti. Önizlemeyi yenileyin.':
    'The document or mapping changed. Update the preview.',
  'Yalnızca doküman sahibi dönüşümü onaylayabilir.':
    'Only the document owner can confirm conversion.',
  'Doküman sahibinin açık onayı gerekiyor.':
    'Explicit confirmation from the document owner is required.',
  'Dokümana erişilemiyor.': 'This document is no longer accessible.',
  'Başlık eşleştirmesi bir nesne olmalıdır.': 'Heading mappings must be supplied as an object.',
  'Seçilen şablonda bu bölüm bulunmuyor.': 'The selected template does not contain this section.',
  'Dokümanda bulunmayan bir başlık seçildi.': 'The selected heading is missing from the document.',
  'Aynı başlık birden fazla bölüme bağlanamaz.': 'Each heading can link to only one section.',
  'Doküman kodu şablonla eşleşiyor.': 'The document code matches the template.',
  'Doküman adı şablonla eşleşiyor.': 'The document title matches the template.',
  'Doküman türü şablonla eşleşiyor.': 'The document type matches the template.',
  'Türün kısa kodu şablonla eşleşiyor.': 'The document type abbreviation matches the template.',
  'Türün madde kodu ön eki şablonla eşleşiyor.':
    'The item prefix for this type matches the template.',
  'Mevcut madde kodlarının ön eki şablonla eşleşiyor.':
    'Existing item prefixes match the template.',
  'Dokümanın içeriğine uygun bir şablon bulunamadı.': 'No template matches the document content.',
  'Dokümandaki bilgiler farklı şablonlara işaret ediyor. Uygun şablonu elle seçin.':
    'The document matches several templates. Select one manually.',
  'Test planının yazılım için mi, sistem veya donanım için mi hazırlandığını belirtin.':
    'Specify whether the test plan covers software or a system or hardware.',
  'Tek bir uygun şablon önerilemedi. Şablonu elle seçin.':
    'There is no single recommendation. Select a template manually.',
  'Birden fazla karşılığı olan başlıklar için eşleştirmeyi elle yapın.':
    'Map headings with multiple matches manually.',
  'Sözleşme adı': 'Contract name',
  'Sözleşme numarası': 'Contract number',
  'SDİL / Çıktı numarası': 'CDRL / Deliverable number',
  Sürüm: 'Version',
  'Rapor numarası': 'Report number',
  'Doküman numarası': 'Document number',
  'İngilizce proje adı': 'Project name in English',
  'İngilizce doküman başlığı': 'Document title in English',
  'Geçerli rapor dönemi (başlangıç ve bitiş tarihleri)':
    'Valid reporting period (start and end dates)',
}

const countMessages = {
  'bölüm yalnızca Word şablonunda yer alacak. Dokümana başlık eklenmeyecek.':
    'Sections only in the Word template (no headings added to the document)',
  'gereksinim kodu TDK 28 biçiminde değil. Mevcut kodlar korunacak.':
    'Requirement codes outside TDK 28 (kept unchanged)',
  'test kodu TDK 28 biçiminde değil. Mevcut kodlar korunacak.':
    'Test codes outside TDK 28 (kept unchanged)',
  'gereksinimin başka bir gereksinimle bağı yok.':
    'Requirements without links to other requirements',
  'gereksinim için doğrulayan test bağı yok.': 'Requirements without a verifying test link',
  'testin gereksinim bağı yok.': 'Tests without a requirement link',
}

function message(text, en) {
  if (!en) return text
  if (Object.hasOwn(messages, text)) return messages[text]
  const match = /^(\d+) (.+)$/.exec(text)
  return match && Object.hasOwn(countMessages, match[2])
    ? `${countMessages[match[2]]} · ${match[1]}`
    : text
}

const freeText = (doc) => doc.blockedReason === 'Serbest metin özgün Word dosyasıyla kullanılır.'
const preparing = (doc) =>
  Boolean(
    doc.prepareRoundId &&
    doc.isOwner &&
    doc.status === 'draft' &&
    !doc.purposeKey &&
    doc.choices.length,
  )
const categories = {
  review: { tr: 'Açık Onay Turu', en: 'Open approval', tone: 'warn' },
  text: { tr: 'Özgün Word', en: 'Original Word', tone: 'neutral' },
  ready: { tr: 'Uygun', en: 'Eligible', tone: 'ok' },
  bound: { tr: 'Bağlı', en: 'Bound', tone: 'accent' },
  blocked: { tr: 'Uygun değil', en: 'Blocked', tone: 'warn' },
}

function category(doc) {
  if (doc.purposeKey) return 'bound'
  if (freeText(doc)) return 'text'
  if (preparing(doc)) return 'review'
  return doc.canApply &&
    doc.isOwner &&
    doc.status === 'draft' &&
    !doc.blockedReason &&
    doc.choices.length
    ? 'ready'
    : 'blocked'
}

function blocker(doc, en) {
  if (doc.blockedReason) return message(doc.blockedReason, en)
  if (doc.purposeKey) return en ? 'Already bound to a template.' : 'Bir şablona zaten bağlı.'
  if (!doc.isOwner)
    return en ? 'Only the document owner can apply.' : 'Yalnızca doküman sahibi uygulayabilir.'
  if (doc.status !== 'draft')
    return en ? 'Only editable drafts are eligible.' : 'Yalnızca düzenlenebilir taslaklar uygundur.'
  if (!doc.choices.length) return en ? 'No compatible Word format.' : 'Uyumlu Word biçimi yok.'
  return en
    ? 'The draft must be editable and fully accessible.'
    : 'Taslak düzenlenebilir olmalı ve dokümana tam erişiminiz olmalı.'
}

// The compatibility catalog distinguishes system/subsystem and software requirements.
// Its names take precedence over the older Word export labels.
const compatibilityFormats = {
  tdk15: {
    tr: 'TDK 15 · Sistem ve Alt Sistem Gereksinimleri',
    en: 'TDK 15 · System and Subsystem Requirements',
  },
  tdk19: {
    tr: 'TDK 19 · Yazılım Gereksinimleri (YGÖ)',
    en: 'TDK 19 · Software Requirements (SRS)',
  },
}

function formatName(doc, key, t, lang) {
  if (!key) return '—'
  const choice = doc.choices.find((entry) => entry.key === key)
  if (lang === 'tr' && choice?.label) return choice.label
  if (Object.hasOwn(compatibilityFormats, key)) return compatibilityFormats[key][lang]
  const label = t(`tpl.source.${key}`)
  return label !== `tpl.source.${key}` ? label : choice?.label || key
}

function languageName(language) {
  return { tr: 'Türkçe', en: 'English' }[language] || '—'
}

function DocumentLink({ projectId, documentId, node, children }) {
  return (
    <a
      className="dc-link ui-focus"
      href={specDocumentPath(projectId, documentId, { node })}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children} <span aria-hidden="true">↗</span>
    </a>
  )
}

function DocumentList({
  rows,
  visible,
  selected,
  onSelect,
  query,
  setQuery,
  filter,
  setFilter,
  saving,
}) {
  const { lang } = useLang()
  const en = lang === 'en'
  const filters = {
    all: en ? 'All documents' : 'Tüm dokümanlar',
    mine: en ? 'My documents' : 'Dokümanlarım',
    ready: categories.ready[lang],
    review: categories.review[lang],
    text: categories.text[lang],
    blocked: categories.blocked[lang],
    bound: categories.bound[lang],
  }
  const counts = { all: rows.length, mine: 0, ready: 0, review: 0, text: 0, blocked: 0, bound: 0 }
  for (const doc of rows) {
    counts[category(doc)]++
    if (doc.isOwner) counts.mine++
  }
  return (
    <aside className="dc-panel dc-browser" aria-label={en ? 'Documents' : 'Dokümanlar'}>
      <div className="dc-filters">
        <div className="relative min-w-0">
          <IconSearch size={16} className="absolute left-2 top-2 text-ui-text-3" />
          <SearchInput
            value={query}
            className="pl-8"
            disabled={saving}
            aria-label={en ? 'Search documents' : 'Doküman ara'}
            placeholder={en ? 'Code, title or owner' : 'Kod, başlık veya sahip'}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Select
          aria-label={en ? 'Filter documents' : 'Dokümanları filtrele'}
          value={filter}
          disabled={saving}
          onChange={(e) => setFilter(e.target.value)}
        >
          {Object.entries(filters).map(([key, label]) => (
            <option key={key} value={key}>
              {label} ({counts[key]})
            </option>
          ))}
        </Select>
      </div>
      <div className="dc-list">
        {visible.map((doc) => {
          const state = categories[category(doc)]
          return (
            <button
              key={doc.id}
              type="button"
              className="dc-row ui-focus"
              data-document-id={doc.id}
              disabled={saving}
              aria-pressed={doc.id === selected?.id}
              onClick={() => onSelect(doc.id)}
            >
              <span className="dc-between">
                <span className="font-mono text-xs font-semibold text-ui-text-2">{doc.code}</span>
                <Badge tone={state.tone}>{state[lang]}</Badge>
              </span>
              <span className="font-semibold">{doc.title}</span>
              <span className="text-xs text-ui-text-3">
                {doc.ownerName || '—'}
                {doc.isOwner && (en ? ' · You' : ' · Siz')}
              </span>
            </button>
          )
        })}
      </div>
      <p className="dc-count" role="status">
        {en ? 'Showing' : 'Gösterilen'} {visible.length} / {rows.length}
      </p>
    </aside>
  )
}

function Warnings({ doc, preview }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const groups = [
    [en ? 'Missing cover fields' : 'Eksik kapak alanları', preview?.missingCover],
    [en ? 'Numbering' : 'Numaralandırma', preview?.numberingWarnings],
    [en ? 'Links' : 'Bağlantılar', preview?.linkWarnings],
    [
      en ? 'Warnings' : 'Uyarılar',
      [...new Set([...(doc.warnings || []), ...(preview?.warnings || [])])],
    ],
  ].filter(([, items]) => items?.length)
  if (!groups.length) return null
  return (
    <div className="dc-message bg-ui-warn-bg text-ui-warn">
      <IconAlert size={17} />
      <div className="space-y-2">
        {groups.map(([label, items]) => (
          <div key={label}>
            <strong>{label}</strong>
            <ul className="list-disc pl-4">
              {items.map((item, index) => (
                <li key={index}>{message(item, en)}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}

function DocumentSummary({ projectId, doc }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const status = stageText(doc.status, t)
  const facts = [
    [en ? 'Requirements' : 'Gereksinimler', doc.requirements],
    [en ? 'Tests' : 'Testler', doc.tests],
    [en ? 'Headings' : 'Başlıklar', doc.headings],
  ]
  return (
    <header className="dc-summary">
      <div className="dc-between">
        <span className="font-mono font-semibold text-ui-accent-soft-fg">{doc.code}</span>
        <DocumentLink projectId={projectId} documentId={doc.id}>
          {en ? 'Open original' : 'Dokümanı aç'}
        </DocumentLink>
      </div>
      <h2 className="text-base font-bold">{doc.title}</h2>
      <p className="text-ui-text-3">
        {[
          doc.ownerName,
          status === `spec.status.${doc.status}` ? doc.status : status,
          doc.versionLabel,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <dl className="dc-facts">
        {facts.map(([label, count]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </header>
  )
}

function MappingPreview({ projectId, preview, mapping, onChange, disabled, dirty }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { document: doc, sections, headings, format, language } = preview
  const [search, setSearch] = useState('')
  // Limit repeated native options on long outlines. List positions disambiguate
  // duplicate titles and allow searching for a heading by its exact position.
  const byId = useMemo(
    () => new Map(headings.map(({ id, title }, i) => [id, { id, label: `${i + 1} · ${title}` }])),
    [headings],
  )
  const needle = search.trim().toLocaleLowerCase(lang)
  const matches = Array.from(byId.values()).filter(
    ({ label }) => !needle || label.toLocaleLowerCase(lang).includes(needle),
  )
  const options = matches.slice(0, 50)
  const exact = /^[1-9]\d*$/.test(needle) && byId.get(headings[Number(needle) - 1]?.id)
  if (exact && !options.includes(exact)) options.unshift(exact)
  const used = new Set(Object.values(mapping).filter(Boolean))
  const unlinked = sections.length - used.size
  const templateOnly = en ? 'Template only' : 'Yalnızca şablonda'
  return (
    <section className="dc-review">
      <h3 className="font-bold">{en ? 'Before and after' : 'Önce ve sonra'}</h3>
      <div className="dc-comparison">
        <div>
          <span>{en ? 'Before · Unbound' : 'Önce · Bağlı değil'}</span>
          <strong>
            {doc.format
              ? formatName(doc, doc.format, t, lang)
              : en
                ? 'No Word format'
                : 'Word biçimi yok'}
          </strong>
          {languageName(doc.language)}
        </div>
        <IconArrowRight size={18} />
        <div>
          <span>{en ? 'After · Bound' : 'Sonra · Bağlı'}</span>
          <strong>{formatName(doc, format, t, lang)}</strong>
          {languageName(language)}
        </div>
      </div>
      <p className="text-ui-text-2">
        {en
          ? 'Only the Word cover purpose, format, language and approved heading links change. Document and item content and numbering stay the same. Unmatched sections appear only in the template. No records or headings are created.'
          : 'Yalnızca Word kapağındaki amaç, biçim, dil ve onayladığınız başlık bağlantıları değişir. Doküman ve madde içerikleri ile numaralar korunur. Eşleşmeyen bölümler yalnızca şablonda görünür. Yeni kayıt veya başlık oluşturulmaz.'}
      </p>
      {!dirty && <DocumentCompatibilityRehearsal preview={preview} />}
      <div className="dc-between">
        <h3 className="font-bold">{en ? 'Heading mapping' : 'Başlık eşleştirme'}</h3>
        <span className="inline-flex items-center gap-1 text-xs text-ui-text-2" role="status">
          <IconLink size={14} />
          {en
            ? `${used.size} linked · ${unlinked} template only`
            : `${used.size} bağlı · ${unlinked} yalnızca şablonda`}
        </span>
      </div>
      {sections.length > 0 && headings.length > 25 && (
        <Field
          label={en ? 'Filter existing headings' : 'Mevcut başlıkları filtrele'}
          help={
            en
              ? `Showing ${options.length} of ${matches.length} matches plus your selections.`
              : `${matches.length} sonuçtan ${options.length} tanesi ve seçili başlıklar gösteriliyor.`
          }
        >
          <SearchInput
            value={search}
            disabled={disabled}
            placeholder={en ? 'List position or heading text' : 'Sıra veya başlık metni'}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
      )}
      {sections.length > 0 && (
        <div className="dc-mappings">
          <div className="dc-mapping dc-mapping-header" aria-hidden="true">
            <span>{en ? 'Template section' : 'Şablon bölümü'}</span>
            <span>{en ? 'Existing heading' : 'Mevcut başlık'}</span>
          </div>
          {sections.map(({ key, title, depth }) => {
            const id = mapping[key]
            const selected = byId.get(id)
            const choices =
              selected && !options.includes(selected) ? [selected, ...options] : options
            return (
              <div className="dc-mapping" key={key}>
                <span style={{ paddingInlineStart: Math.min(4, Math.max(0, depth - 1)) * 12 }}>
                  {depth > 1 && <span aria-hidden="true">↳ </span>}
                  {title}
                </span>
                <div className="flex min-w-0 items-center gap-2">
                  <Select
                    data-section-key={key}
                    aria-label={`${en ? 'Existing heading for' : 'Mevcut başlık ·'} ${title}`}
                    title={selected?.label}
                    value={id ?? ''}
                    disabled={disabled || !headings.length}
                    onChange={(e) => onChange({ ...mapping, [key]: e.target.value || null })}
                  >
                    <option value="">{templateOnly}</option>
                    {choices.map((heading) => (
                      <option
                        key={heading.id}
                        value={heading.id}
                        disabled={heading.id !== id && used.has(heading.id)}
                      >
                        {heading.label}
                      </option>
                    ))}
                  </Select>
                  {id && (
                    <DocumentLink projectId={projectId} documentId={doc.id} node={id}>
                      <span className="sr-only">
                        {en ? 'Open heading' : 'Başlığı aç'} {title}
                      </span>
                    </DocumentLink>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {dirty ? (
        <p className="font-medium text-ui-warn" role="status">
          {en
            ? 'Mapping changed. Update the preview to review warnings and confirm.'
            : 'Eşleştirme değişti. Uyarıları inceleyip onaylamak için önizlemeyi güncelleyin.'}
        </p>
      ) : (
        <Warnings doc={doc} preview={preview} />
      )}
    </section>
  )
}

function validPreview(result, id, selection) {
  if (
    result?.document?.id !== id ||
    result.format !== selection.format ||
    result.language !== selection.language
  )
    return false
  if (
    result.canApply &&
    (typeof result.token !== 'string' ||
      !result.token ||
      !result.document.choices.some(({ key }) => key === selection.format))
  )
    return false
  if (new Set(result.sections.map(({ key }) => key)).size !== result.sections.length) return false
  const ids = new Set(result.headings.map((heading) => heading.id))
  const linked = result.sections.map((section) => section.nodeId).filter((node) => node !== null)
  if (new Set(linked).size !== linked.length || !linked.every((node) => ids.has(node))) return false
  // A refreshed preview must not silently reassign a heading the owner removed.
  return (
    !selection.mapping ||
    (result.sections.length === Object.keys(selection.mapping).length &&
      result.sections.every(({ key, nodeId }) => selection.mapping[key] === nodeId))
  )
}

const requiresRefresh = (error) => [403, 404, 409, 412].includes(error?.status)

function requestError(error, en) {
  const detail = error.serverMessage || error.message
  if (error.code?.startsWith('COMPATIBILITY_') && Object.hasOwn(messages, detail)) {
    return (
      message(detail, en) +
      (requiresRefresh(error) ? (en ? ' Refresh the list.' : ' Listeyi yenileyin.') : '')
    )
  }
  if (requiresRefresh(error))
    return en
      ? 'The document or your access changed. Refresh the list and preview again.'
      : 'Doküman veya erişiminiz değişti. Listeyi yenileyip yeniden önizleyin.'
  if (error.applying)
    return en
      ? 'Could not verify the result. Refresh the list before trying again.'
      : 'İşlem sonucu doğrulanamadı. Tekrar denemeden önce listeyi yenileyin.'
  return (
    message(error?.message, en) ||
    (en ? 'Preview unavailable. Try again.' : 'Önizleme alınamadı. Yeniden deneyin.')
  )
}

function DocumentReview({
  projectId,
  actor,
  doc,
  returned,
  saving,
  setSaving,
  onApplied,
  onReload,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [withdrawal, setWithdrawal] = useState('')
  const [format, setFormat] = useState(
    () =>
      [returned?.format, doc.recommendation?.key, doc.format].find((value) =>
        doc.choices.some(({ key }) => key === value),
      ) || '',
  )
  const [language, setLanguage] = useState(returned?.language || doc.language || lang)
  const [review, setReview] = useState(null)
  const [edits, setEdits] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const active = useRef(null)
  useLayoutEffect(() => () => active.current?.abort(), [])

  const preview = review?.result
  const current = preview?.document || doc
  const available = (key) => current.choices.some((choice) => choice.key === key)
  const recommended = available(current.recommendation?.key) ? current.recommendation : null
  const canPrepare =
    preparing(doc) && preparing(current) && doc.prepareRoundId === current.prepareRoundId
  const eligible = category(doc) === 'ready' && category(current) === 'ready'
  const canPreview = eligible || canPrepare
  const reason = !eligible
    ? blocker(current, en)
    : preview && (!preview.canApply || preview.blockedReason)
      ? message(preview.blockedReason, en) || blocker(current, en)
      : null
  const canConfirm = eligible && preview && !reason && !edits && !loading && !saving && !error
  const mapping =
    edits ||
    (preview && Object.fromEntries(preview.sections.map(({ key, nodeId }) => [key, nodeId])))

  function reset() {
    active.current?.abort()
    active.current = null
    setLoading(false)
    setReview(null)
    setEdits(null)
    setConfirmed(false)
    setError(null)
  }

  async function loadPreview() {
    if (!canPreview || !available(format) || active.current) return
    const controller = new AbortController()
    active.current = controller
    const selection = { format, language, ...(edits && { mapping: edits }) }
    setLoading(true)
    setConfirmed(false)
    setError(null)
    try {
      const result = await previewDocumentCompatibility(projectId, doc.id, selection, {
        signal: controller.signal,
        expectedActorId: actor,
      })
      if (controller.signal.aborted) return
      if (!validPreview(result, doc.id, selection)) {
        setError({ status: 409 })
        setReview(null)
        setEdits(null)
        return
      }
      setReview({ selection, result })
      setEdits(null)
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err)
        if (requiresRefresh(err)) {
          setReview(null)
          setEdits(null)
        }
      }
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setLoading(false)
      }
    }
  }

  async function returnToDraft() {
    if (!canPrepare || !preview?.canWithdraw || saving || active.current || !withdrawal.trim())
      return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    setError(null)
    try {
      const result = await runSignedVote(
        (body) =>
          withdrawRound(projectId, doc.id, body, {
            signal: controller.signal,
            expectedActorId: actor,
          }),
        { reason: withdrawal.trim(), compatibilityRoundId: doc.prepareRoundId },
        {
          entityType: 'document',
          entityId: doc.id,
          meaning: 'withdraw',
          meaningLabel: t('bo.sign.withdraw'),
          recordLabel: doc.code + ' · ' + doc.title,
        },
      )
      if (controller.signal.aborted || !result) return
      if (result.status !== 'withdrawn' || result.roundId !== doc.prepareRoundId) throw new Error()
      onReload({ id: doc.id, code: doc.code, format, language })
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== 'AbortError') setError(err)
    } finally {
      if (!controller.signal.aborted) {
        setSaving(false)
        active.current = null
      }
    }
  }

  async function apply() {
    if (!canConfirm || !confirmed || active.current) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    try {
      const result = await applyDocumentCompatibility(
        projectId,
        doc.id,
        review.selection,
        preview.token,
        confirmed,
        {
          signal: controller.signal,
          expectedActorId: actor,
        },
      )
      if (controller.signal.aborted) return
      if (result.documentId !== doc.id || result.purposeKey !== format) throw new Error()
      onApplied(result)
    } catch (err) {
      if (!controller.signal.aborted) {
        setReview(null)
        setConfirmed(false)
        setError({
          applying: true,
          status: err?.status,
          code: err?.code,
          serverMessage: err?.serverMessage || err?.message,
        })
      }
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setSaving(false)
      }
    }
  }

  const needsRefresh = error?.applying || requiresRefresh(error)
  const previewButton = (
    <Button
      variant="primary"
      data-testid="dc-preview"
      loading={loading}
      disabled={!format || saving}
      onClick={loadPreview}
    >
      {edits ? (en ? 'Update preview' : 'Önizlemeyi güncelle') : en ? 'Preview' : 'Önizle'}
    </Button>
  )
  return (
    <article className="dc-panel dc-detail">
      <DocumentSummary projectId={projectId} doc={current} />
      <div className="dc-body">
        {reason && (
          <div className="dc-message bg-ui-surface-2 text-ui-text-2" role="status">
            {current.purposeKey || freeText(current) ? (
              <IconCheckCircle size={16} />
            ) : (
              <IconLock size={16} />
            )}
            <div>
              <strong>
                {current.purposeKey
                  ? formatName(current, current.purposeKey, t, lang) +
                    ' · ' +
                    languageName(current.language)
                  : freeText(current)
                    ? en
                      ? 'Original Word document'
                      : 'Serbest Doküman'
                    : canPrepare
                      ? en
                        ? 'Open approval round'
                        : 'Açık Onay Turu'
                      : en
                        ? 'Template unavailable'
                        : 'Şablon Şu Anda Uygulanamıyor'}
              </strong>
              <p>
                {current.purposeKey
                  ? en
                    ? 'Word export uses this template. No migration is needed.'
                    : 'Word çıktısı bu şablonla hazırlanır. Bu doküman için geçiş işlemi gerekmiyor.'
                  : canPrepare
                    ? en
                      ? 'Preview a template below. Withdrawing the round is a separate action.'
                      : 'Şablon seçip önizleyebilirsiniz. Önizleme açık turu değiştirmez.'
                    : reason}
              </p>
            </div>
          </div>
        )}
        {!current.purposeKey && !freeText(current) && (!preview || !canPreview) && (
          <Warnings doc={current} preview={preview} />
        )}
        {!current.purposeKey && recommended && (
          <div className="dc-recommendation">
            <p className="font-semibold text-ui-accent-soft-fg">
              {en ? 'Recommended' : 'Önerilen'} · {formatName(current, recommended.key, t, lang)}
            </p>
            <ul className="list-disc pl-4 text-ui-text-2">
              {recommended.reasons.map((reason, index) => (
                <li key={index}>{message(reason, en)}</li>
              ))}
            </ul>
          </div>
        )}
        {canPreview && !needsRefresh && (
          <div className="dc-options">
            <Field label={en ? 'Word format' : 'Word biçimi'}>
              <Select
                data-testid="dc-format"
                value={format}
                title={formatName(current, format, t, lang)}
                disabled={saving}
                onChange={(e) => {
                  reset()
                  setFormat(e.target.value)
                }}
              >
                <option value="" disabled>
                  {en ? 'Choose a format' : 'Biçim seçin'}
                </option>
                {current.choices.map(({ key }) => (
                  <option key={key} value={key}>
                    {formatName(current, key, t, lang)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={en ? 'Document language' : 'Doküman dili'}>
              <Select
                value={language}
                disabled={saving}
                onChange={(e) => {
                  reset()
                  setLanguage(e.target.value)
                }}
              >
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
              </Select>
            </Field>
            {!preview && previewButton}
          </div>
        )}
        {error && (
          <div className="dc-between">
            <p role="alert" className="text-ui-err">
              {requestError(error, en)}
            </p>
            {needsRefresh && (
              <Button onClick={onReload}>{en ? 'Refresh list' : 'Listeyi yenile'}</Button>
            )}
          </div>
        )}
        {preview && canPreview && (
          <>
            <MappingPreview
              projectId={projectId}
              preview={preview}
              mapping={mapping}
              dirty={!!edits}
              disabled={saving || loading || !!reason}
              onChange={(next) => {
                setEdits(next)
                setConfirmed(false)
              }}
            />
            {edits && <div className="flex justify-end">{previewButton}</div>}
            {canPrepare && !preview.canWithdraw && (
              <p role="alert" className="text-ui-err">
                {message(preview.blockedReason, en) || reason}
              </p>
            )}
            {canPrepare && preview.canWithdraw && !needsRefresh && (
              <div className="dc-return">
                <strong>
                  {en ? 'Return to draft before applying' : 'Şablonu Uygulamak İçin Taslağa Dönün'}
                </strong>
                <p>
                  {en
                    ? 'Withdrawal closes the round and notifies participants. The round stays in history. Review the updated draft before applying the template.'
                    : 'Geri çekme işlemi açık turu kapatır ve katılımcılara bildirim gönderir. Tur geçmişte kalır. Şablonu uygulamadan önce güncel taslağı yeniden kontrol edersiniz.'}
                </p>
                <Field label={en ? 'Reason for withdrawal' : 'Geri Çekme Gerekçesi'}>
                  <input
                    value={withdrawal}
                    onChange={(e) => setWithdrawal(e.target.value)}
                    className="input w-full"
                    maxLength={1000}
                    disabled={saving}
                  />
                </Field>
                <Button
                  disabled={saving || loading || withdrawal.trim().length < 3}
                  onClick={returnToDraft}
                >
                  {en ? 'Withdraw round and return to draft' : 'Turu Geri Çek Ve Taslağa Dön'}
                </Button>
              </div>
            )}
            {!edits && eligible && !reason && (
              <div className="dc-confirm">
                <label className="ui-check-hit">
                  <input
                    type="checkbox"
                    data-testid="dc-owner-confirm"
                    checked={confirmed}
                    disabled={saving}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {en
                    ? 'As the document owner, I confirm the Word format, language and heading links shown above.'
                    : 'Doküman sahibi olarak yukarıdaki Word biçimini, dili ve başlık eşleştirmelerini onaylıyorum.'}
                </label>
                <Button
                  variant="primary"
                  data-testid="dc-apply"
                  loading={saving}
                  disabled={!confirmed || !canConfirm}
                  onClick={apply}
                >
                  {en ? 'Apply to document' : 'Dokümana uygula'}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </article>
  )
}

function CompatibilityCenter({ projectId, actor }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [returned, setReturned] = useState(null)
  const refreshProject = useRefreshAfterImport(projectId)

  useEffect(() => {
    const controller = new AbortController()
    listDocumentCompatibility(projectId, { signal: controller.signal, expectedActorId: actor })
      .then(({ documents }) => {
        if (!controller.signal.aborted) setRows(documents)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [projectId, actor, round])

  function reload(resume) {
    setReturned(resume?.id ? resume : null)
    if (resume?.id) {
      setSelectedId(resume.id)
      setFilter('all')
      refreshProject()
    }
    setFailed(false)
    setRows(null)
    setReceipt(null)
    setRound((value) => value + 1)
  }

  const needle = query.trim().toLocaleLowerCase(lang)
  const visible = rows?.filter(
    (doc) =>
      (filter === 'all' || (filter === 'mine' ? doc.isOwner : category(doc) === filter)) &&
      (!needle ||
        [doc.code, doc.title, doc.ownerName].some((value) =>
          value?.toLocaleLowerCase(lang).includes(needle),
        )),
  )
  const firstReady = visible?.find((doc) => category(doc) === 'ready') || visible?.find(preparing)
  const selected = visible?.find((doc) => doc.id === selectedId) || firstReady || visible?.[0]
  const available = rows?.filter((doc) => category(doc) === 'ready').length || 0
  const rounds = rows?.filter(preparing).length || 0
  const loading = !rows && !failed

  function onApplied(result) {
    reload()
    setReceipt({ code: selected.code, count: result.linkedHeadings })
    setSelectedId(result.documentId)
    setFilter('all')
    refreshProject()
  }

  return (
    <div className="dc-center" data-testid="document-compatibility">
      <header className="dc-between dc-header">
        <div className="flex items-start gap-3">
          <span className="dc-icon">
            <IconReview size={22} />
          </span>
          <div>
            <h1 className="text-base font-bold">{t('page.documentCompatibility.title')}</h1>
            <p className="text-ui-text-3">
              {en
                ? 'Connect older documents to a Word template. Only the owner can apply the preview.'
                : 'Eski dokümanları Word şablonuna bağlayın. Önizlemeyi yalnızca doküman sahibi onaylayabilir.'}
            </p>
          </div>
        </div>
        <Button onClick={reload} disabled={saving || loading}>
          <IconRefresh size={15} />
          {en ? 'Refresh' : 'Yenile'}
        </Button>
      </header>
      {rows?.length > 0 && (
        <div className="dc-queue">
          <strong>
            {available || rounds
              ? en
                ? `${available} ready · ${rounds} with open approval`
                : `${available} hazır taslak · ${rounds} açık onay turu`
              : en
                ? 'No drafts awaiting your action'
                : 'Sizin İşlem Yapabileceğiniz Taslak Yok'}
          </strong>
          <span>
            {en ? 'Linked' : 'Şablona bağlı'} · {rows.filter((doc) => doc.purposeKey).length}
          </span>
          <span>
            {en ? 'Original Word' : 'Serbest doküman'} · {rows.filter(freeText).length}
          </span>
          {available + rounds > 0 && (
            <Button
              size="sm"
              onClick={() => {
                setFilter('all')
                setQuery('')
                setSelectedId(
                  (rows.find((doc) => category(doc) === 'ready') || rows.find(preparing))?.id,
                )
              }}
              disabled={saving}
            >
              {en ? 'Open first draft' : 'İlk Taslağı Aç'} <IconArrowRight size={14} />
            </Button>
          )}
        </div>
      )}
      {returned && (
        <p role="status" className="dc-message bg-ui-ok-bg text-ui-ok">
          {returned.code} ·{' '}
          {en
            ? 'Round withdrawn. Preview the draft again before applying.'
            : 'Tur geri çekildi. Şablonu uygulamadan önce taslağı yeniden önizleyin.'}
        </p>
      )}
      {receipt && (
        <div className="dc-message bg-ui-ok-bg text-ui-ok" role="status">
          <IconCheckCircle />
          {en
            ? `${receipt.code} bound to the template. Linked headings · ${receipt.count}`
            : `${receipt.code} şablona bağlandı. Bağlanan başlık sayısı · ${receipt.count}`}
        </div>
      )}
      {loading && <SkeletonRows label={en ? 'Loading documents' : 'Dokümanlar yükleniyor'} />}
      {failed && (
        <p className="dc-panel p-4 text-ui-err" role="alert">
          {en
            ? 'Could not load documents. Refresh to try again.'
            : 'Dokümanlar yüklenemedi. Listeyi yenileyip tekrar deneyin.'}
        </p>
      )}
      {rows?.length === 0 && (
        <EmptyState
          className="dc-panel"
          illustration="doc"
          title={en ? 'No documents to show' : 'Gösterilecek doküman yok'}
        />
      )}
      {rows?.length > 0 && (
        <div className="dc-layout">
          <DocumentList
            rows={rows}
            visible={visible}
            selected={selected}
            onSelect={setSelectedId}
            query={query}
            setQuery={setQuery}
            filter={filter}
            setFilter={setFilter}
            saving={saving}
          />
          {selected ? (
            <DocumentReview
              key={selected.id}
              doc={selected}
              returned={returned?.id === selected.id ? returned : null}
              projectId={projectId}
              actor={actor}
              saving={saving}
              setSaving={setSaving}
              onApplied={onApplied}
              onReload={reload}
            />
          ) : (
            <EmptyState
              className="dc-panel"
              illustration="search"
              title={en ? 'No matching documents' : 'Eşleşen doküman yok'}
              action={
                <Button
                  onClick={() => {
                    setQuery('')
                    setFilter('all')
                  }}
                >
                  {en ? 'Clear filters' : 'Filtreleri temizle'}
                </Button>
              }
            />
          )}
        </div>
      )}
    </div>
  )
}

export default function DocumentCompatibility({ projectId }) {
  const scope = useReadAccessScope(projectId)
  const { currentUser, can } = useAuth()
  if (!scope.enabled) return null
  if (!can('read')) return <NoReadAccess />
  return <CompatibilityCenter key={scope.key} projectId={projectId} actor={currentUser.id} />
}
