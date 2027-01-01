import Mark from '../components/common/Mark.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import LoadError from '../components/common/LoadError.jsx'
import { canExportStructured } from '../utils/documentOwnership.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  IconAlert,
  IconArrowRight,
  IconCheckCircle,
  IconLink,
  IconLock,
} from '../components/common/Icons.jsx'
import { stageText } from '../components/spec/docStage.js'
import WordCoverDialog from '../components/spec/WordCoverDialog.jsx'
import { useExportAccess } from '../components/templates/ExportChoices.jsx'
import { downloadBoundWord } from '../components/templates/compatibilityWord.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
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
import { TDK_FORMATS } from '../services/wordCoverService.js'
import { runSignedVote } from '../utils/signedVote.js'
import { specDocumentPath } from '../utils/routes.js'
import { foldLoose } from '../utils/search.js'
import DocumentCompatibilityRehearsal from './DocumentCompatibilityRehearsal.jsx'
import './documentCompatibility.css'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal, { useSettledSignal } from '../components/ui/useOutcomeSignal.js'

// The API currently returns Turkish messages. Keep unknown messages intact and
// translate only exact server text, never document titles or heading content.
// A { tr, en } entry also rewords the message on the Turkish screen.
const ownerSelects = {
  tr: 'Şablonu doküman sahibi seçer.',
  en: 'The document owner selects the template.',
}
const messages = {
  'Açık onay turu var. Şablonu uygulamak için önce turu geri çekin.':
    'An approval round is open. Withdraw the round before applying a template.',
  'Onaylı sürüm korunur. Değişiklik için yeni taslak sürümü açın.':
    'Approved versions are protected. Open a new draft to make changes.',
  'Doküman işlemde veya kilitli. Süreci dokümandan inceleyin ve düzenlenebilir taslakla devam edin.':
    'This document is in progress or locked. Review its workflow and continue with an editable draft.',
  'Dokümanın amacı zaten belirlenmiş.': 'This document already has a purpose.',
  'Serbest dokümanlara burada şablon uygulanmaz. İçeriği Doküman Haritası’ndan açabilirsiniz.':
    'Templates do not apply to free-form documents here. Open the content from the document map.',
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
  'Yalnızca doküman sahibi onaylayabilir.': ownerSelects,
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
  'Proje adı': 'Project name',
  'Doküman başlığı': 'Document title',
  'Kalite şablonu': 'Quality template',
  'Şablon dili': 'Template language',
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
  'gereksinimin başka bir gereksinimle bağlantısı yok.':
    'Requirements without links to other requirements',
  'gereksinim için doğrulayan test bağı yok.': 'Requirements without a verifying test link',
  'gereksinim için doğrulayan test bağlantısı yok.': 'Requirements without a verifying test link',
  'testin gereksinim bağı yok.': 'Tests without a requirement link',
  'testin gereksinim bağlantısı yok.': 'Tests without a requirement link',
}

// Selection and mapping advice only helps the person who can act on it.
const ownerAdvice = new Set([
  'Dokümandaki bilgiler farklı şablonlara işaret ediyor. Uygun şablonu elle seçin.',
  'Test planının yazılım için mi, sistem veya donanım için mi hazırlandığını belirtin.',
  'Tek bir uygun şablon önerilemedi. Şablonu elle seçin.',
  'Birden fazla karşılığı olan başlıklar için eşleştirmeyi elle yapın.',
])

function message(text, en) {
  const known = Object.hasOwn(messages, text) ? messages[text] : null
  if (known?.tr) return known[en ? 'en' : 'tr']
  if (!en) return text
  if (known) return known
  const match = /^(\d+) (.+)$/.exec(text)
  return match && Object.hasOwn(countMessages, match[2])
    ? `${countMessages[match[2]]} · ${match[1]}`
    : text
}

const freeText = (doc) =>
  doc.freeDocument ?? doc.blockedReason === 'Serbest metin özgün Word dosyasıyla kullanılır.'
const preparing = (doc) =>
  Boolean(
    doc.prepareRoundId &&
    doc.isOwner &&
    doc.status === 'draft' &&
    !doc.purposeKey &&
    doc.choices.length,
  )
const categories = {
  review: { tr: 'Açık onay turu', en: 'Open approval', tone: 'warn' },
  text: { tr: 'Şablon gerekmiyor', en: 'No template needed', tone: 'neutral' },
  ready: { tr: 'Şablon bağlamaya uygun', en: 'Eligible for template binding', tone: 'neutral' },
  bound: { tr: 'Bağlı', en: 'Bound', tone: 'neutral' },
  blocked: { tr: 'Şablon uygulanamaz', en: 'Template cannot be applied', tone: 'neutral' },
  missing: { tr: 'Şablon seçilmedi', en: 'No template selected', tone: 'neutral' },
  cover: { tr: 'Kapak alanı eksik', en: 'Missing cover fields', tone: 'warn' },
  output: { tr: 'Çıktı hazır', en: 'Output ready', tone: 'ok' },
}

// Eligibility is an action for the current owner. Output status describes the saved document.
function outputStatus(doc) {
  if (freeText(doc)) return null
  if (!doc.purposeKey || doc.format !== doc.purposeKey || !TDK_FORMATS.includes(doc.format))
    return 'missing'
  if (!Array.isArray(doc.missingCover)) return null
  return doc.missingCover.length ? 'cover' : 'output'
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
  if (!doc.isOwner) return ownerSelects[en ? 'en' : 'tr']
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
      {children}{' '}
      <span aria-hidden="true">
        <Mark>↗</Mark>
      </span>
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
    missing: categories.missing[lang],
    cover: categories.cover[lang],
    output: categories.output[lang],
    review: categories.review[lang],
    text: categories.text[lang],
    blocked: categories.blocked[lang],
    bound: categories.bound[lang],
  }
  const counts = Object.fromEntries(Object.keys(filters).map((key) => [key, 0]))
  counts.all = rows.length
  for (const doc of rows) {
    counts[category(doc)]++
    const output = outputStatus(doc)
    if (output) counts[output]++
    if (doc.isOwner) counts.mine++
  }
  return (
    <aside className="card dc-browser" aria-label={en ? 'Documents' : 'Dokümanlar'}>
      <div className="dc-filters">
        <SearchInput
          value={query}
          disabled={saving}
          aria-label={en ? 'Search documents' : 'Doküman ara'}
          placeholder={en ? 'Code, title or owner' : 'Kod, başlık veya sahip'}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          aria-label={en ? 'Filter documents' : 'Dokümanları süz'}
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
          // Satırda tek durum: çıktının eksiği ya da hazır oluşu, yoksa sıradaki iş.
          const output = outputStatus(doc)
          const state = categories[output && output !== 'missing' ? output : category(doc)]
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
                <span className="font-mono text-xs text-ui-text-2">{doc.code}</span>
                <Badge tone={state.tone}>{state[lang]}</Badge>
              </span>
              <span className="font-semibold">{doc.title}</span>
              <span className="text-xs text-ui-text-2">
                {doc.ownerName || '—'}
                {doc.isOwner && (en ? ' · You' : ' · Siz')}
              </span>
            </button>
          )
        })}
      </div>
      <p className={visible.length < rows.length ? 'dc-count' : 'sr-only'} role="status">
        {en ? 'Showing' : 'Gösterilen'} {visible.length} / {rows.length}
      </p>
    </aside>
  )
}

function Warnings({ doc, preview }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const groups = [
    [
      en ? 'Missing cover fields' : 'Eksik kapak alanları',
      preview?.missingCover ?? doc.missingCover,
    ],
    [en ? 'Numbering' : 'Numaralandırma', preview?.numberingWarnings],
    [en ? 'Links' : 'Bağlantılar', preview?.linkWarnings],
    [
      en ? 'Warnings' : 'Uyarılar',
      [...new Set([...(doc.warnings || []), ...(preview?.warnings || [])])].filter(
        (item) => doc.isOwner || !ownerAdvice.has(item),
      ),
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
        <h2 className="text-[15px] font-semibold">{doc.title}</h2>
        <DocumentLink projectId={projectId} documentId={doc.id}>
          {en ? 'Open original' : 'Dokümanı aç'}
        </DocumentLink>
      </div>
      <p className="text-ui-text-2">
        <span className="font-mono">{doc.code}</span>
        {[
          doc.ownerName,
          status === `spec.status.${doc.status}` ? doc.status : status,
          doc.versionLabel,
        ]
          .filter(Boolean)
          .map((x) => ` · ${x}`)
          .join('')}
      </p>
      <dl className="dc-facts text-ui-text-2">
        {facts.map(([label, count]) => (
          <div key={label} className="flex gap-1">
            <dt>{label}</dt>
            <dd className="tabular-nums text-ui-text">{count ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </header>
  )
}

function StepTitle({ number, focusRef, children }) {
  return (
    <h3 className="dc-step ui-focus" ref={focusRef} tabIndex={focusRef ? -1 : undefined}>
      <span aria-hidden="true">{number}</span>
      {children}
    </h3>
  )
}

function HeadingMapping({ projectId, preview, mapping, onChange, disabled, focusRef }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const { document: doc, sections, headings } = preview
  const [search, setSearch] = useState('')
  const [showAll, setShowAll] = useState(false)
  // Limit repeated native options on long outlines. List positions disambiguate
  // duplicate titles and allow searching for a heading by its exact position.
  const byId = useMemo(
    () => new Map(headings.map(({ id, title }, i) => [id, { id, label: `${i + 1} · ${title}` }])),
    [headings],
  )
  const needle = foldLoose(search).trim()
  const matches = Array.from(byId.values()).filter(
    ({ label }) => !needle || foldLoose(label).includes(needle),
  )
  const options = matches.slice(0, 50)
  const exact = /^[1-9]\d*$/.test(needle) && byId.get(headings[Number(needle) - 1]?.id)
  if (exact && !options.includes(exact)) options.unshift(exact)
  const used = new Set(Object.values(mapping).filter(Boolean))
  const unlinked = sections.length - used.size
  const templateOnly = en ? 'Template only' : 'Yalnızca şablonda'
  // Keep a row in place while the user changes it. Recompute the short list
  // from the server's reviewed links only after refreshing the preview.
  const pending = sections.filter((section) => !section.nodeId)
  const canShorten = sections.length > 6 && pending.length > 0 && pending.length < sections.length
  const visible = canShorten && !showAll ? pending : sections
  return (
    <section className="dc-review">
      <div className="dc-between">
        <StepTitle number={2} focusRef={focusRef}>
          {en ? 'Heading mapping' : 'Başlık eşleştirme'}
        </StepTitle>
        <span className="inline-flex items-center gap-1 text-xs text-ui-text-2" role="status">
          <IconLink size={14} />
          {en
            ? `${used.size} linked · ${unlinked} template only`
            : `${used.size} bağlı · ${unlinked} yalnızca şablonda`}
        </span>
      </div>
      <div className="dc-between">
        <p className="text-xs text-ui-text-2">
          {en
            ? 'Check the suggested links. Leave a section blank to keep it in Word only.'
            : 'Önerilen eşleşmeleri kontrol edin. Boş bıraktığınız bölümler yalnızca Word’de görünür.'}
        </p>
        {canShorten && (
          <Button size="sm" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
            {showAll
              ? en
                ? 'Show unmatched sections'
                : 'Eşleşmeyenleri göster'
              : en
                ? `Show all sections (${sections.length})`
                : `Tüm bölümleri göster (${sections.length})`}
          </Button>
        )}
      </div>
      {headings.length > 25 && (
        <Field
          label={en ? 'Filter existing headings' : 'Mevcut başlıkları süz'}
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
      {visible.length > 0 && (
        <div className="dc-mappings">
          <div className="dc-mapping dc-mapping-header" aria-hidden="true">
            <span>{en ? 'Template section' : 'Şablon bölümü'}</span>
            <span>{en ? 'Existing heading' : 'Mevcut başlık'}</span>
          </div>
          {visible.map(({ key, title, depth }) => {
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
    </section>
  )
}

function OutputPreview({ preview, hasMapping, focusRef }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { document: doc, format, language, headings, sections } = preview
  const sources = useMemo(
    () => new Map(headings.map((h, i) => [h.id, `${i + 1} · ${h.title}`])),
    [headings],
  )
  return (
    <section className="dc-review">
      <div className="dc-between">
        <StepTitle number={hasMapping ? 3 : 2} focusRef={focusRef}>
          {en ? 'Preview' : 'Önizleme'}
        </StepTitle>
        <span className="text-xs text-ui-text-2">{en ? 'Before and after' : 'Önce ve sonra'}</span>
      </div>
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
        {!hasMapping && (en ? 'No headings to map. ' : 'Eşleştirilecek başlık yok. ')}
        {en
          ? 'The cover and heading links will change. Content and numbering stay the same. Check the page layout in the downloaded Word draft.'
          : 'Kapak ve başlık bağlantıları güncellenir. İçerik ve numaralar korunur. Sayfa düzenini indirdiğiniz Word taslağında kontrol edin.'}
      </p>
      {sections.length > 0 && (
        <details className="dc-outline" open={!hasMapping}>
          <summary className="ui-focus cursor-pointer font-semibold">
            {en ? 'Template section order' : 'Şablondaki bölüm sırası'} · {sections.length}
          </summary>
          <ol className="dc-mappings mt-2" data-testid="dc-outline">
            {sections.map(({ key, title, depth, nodeId }) => (
              <li key={key} className="dc-mapping">
                <span style={{ paddingInlineStart: Math.min(4, Math.max(0, depth - 1)) * 12 }}>
                  {title}
                </span>
                <span className="text-ui-text-2">
                  {sources.get(nodeId) || (en ? 'Template only' : 'Yalnızca şablonda')}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
      <DocumentCompatibilityRehearsal preview={preview} />
      <Warnings doc={doc} preview={preview} />
    </section>
  )
}

function validPreview(result, id, selection) {
  if (
    result?.document?.id !== id ||
    result.format !== selection.format ||
    result.language !== selection.language ||
    !Array.isArray(result.sections) ||
    !Array.isArray(result.headings) ||
    !Array.isArray(result.document.choices)
  )
    return false
  if (
    result.canApply &&
    (typeof result.token !== 'string' ||
      !result.token ||
      !result.document.choices.some(({ key }) => key === selection.format))
  )
    return false
  const keys = new Set(result.sections.map((section) => section?.key))
  if (
    keys.size !== result.sections.length ||
    [...keys].some((key) => typeof key !== 'string' || !key)
  )
    return false
  const ids = new Set(result.headings.map((heading) => heading?.id))
  if (ids.size !== result.headings.length || [...ids].some((id) => typeof id !== 'string' || !id))
    return false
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
      : 'İşlem sonucu doğrulanamadı. Yeniden denemeden önce listeyi yenileyin.'
  return (
    message(error?.message, en) ||
    (en ? 'Preview unavailable. Try again.' : 'Önizleme alınamadı. Yeniden deneyin.')
  )
}

function downloadMessage(code, en) {
  if (code === 'WORD_COVER_PERIOD')
    return en
      ? 'Set a valid reporting period in Cover details before downloading.'
      : 'İndirmeden önce kapak bilgilerine geçerli bir rapor dönemi girin.'
  if (code === 'TDK_SOURCE')
    return en
      ? 'Could not verify the saved template or Word file. Refresh the list and check the cover.'
      : 'Kayıtlı şablon veya Word dosyası doğrulanamadı. Listeyi yenileyip kapağı kontrol edin.'
  return en
    ? 'Could not download Word. Check your access and try again using the saved template.'
    : 'Word dosyası indirilemedi. Erişiminizi kontrol edip kayıtlı şablonla yeniden deneyin.'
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
  downloadIssue,
  onDownloadIssue,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [withdrawal, setWithdrawal] = useState('')
  const [format, setFormat] = useState(
    () =>
      [returned?.format, doc.format, doc.recommendation?.key].find((value) =>
        doc.choices.some(({ key }) => key === value),
      ) || '',
  )
  const [language, setLanguage] = useState(returned?.language || doc.language || lang)
  const [review, setReview] = useState(null)
  const [edits, setEdits] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [coverOpen, setCoverOpen] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const { denied, testsDenied } = useExportAccess()
  const active = useRef(null)
  const mappingTitle = useRef(null)
  const previewTitle = useRef(null)
  useLayoutEffect(() => () => active.current?.abort(), [])

  const preview = review?.result
  useLayoutEffect(() => {
    if (!review) return
    const title = review.selection.mapping ? previewTitle : mappingTitle
    const target = title.current || previewTitle.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest' })
  }, [review])
  const current = preview?.document || doc
  const output = outputStatus(current)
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
  const hasMapping = Boolean(preview?.sections.length && preview.headings.length)
  const template = doc.purposeKey || format
  const auth = useAuth()
  // Compatibility rows expose isOwner for the scoped actor, without an owner ID.
  const exportDoc = current.isOwner ? { ...current, ownerId: actor } : current
  const downloadBlock = !canExportStructured(exportDoc, projectId, auth)
    ? en
      ? 'Only the owner, project lead, configuration manager or a manager with access to all projects can export.'
      : 'Çıktıyı doküman sahibi, Proje Yürütücüsü, Konfigürasyon Sorumlusu veya Yönetici alabilir.'
    : denied
      ? t('exportUx.denied')
      : testsDenied && (current.tests > 0 || ['tdk21', 'tdk22'].includes(template))
        ? t('exportUx.testsDenied')
        : !TDK_FORMATS.includes(template) || (doc.purposeKey && doc.format !== template)
          ? t('tpl.err.TDK_SOURCE')
          : null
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

  async function loadPreview(links = edits) {
    if (!canPreview || !available(format) || active.current) return
    const controller = new AbortController()
    active.current = controller
    const selection = { format, language, ...(links && { mapping: links }) }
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

  function coverSaved(saved) {
    onDownloadIssue(null)
    if (doc.purposeKey) {
      onReload({ id: doc.id })
      return
    }
    // A cover write invalidates the token. Keep explicit links (including
    // nulls) only for the same template and request a new owner decision.
    reset()
    if (saved.format && saved.format !== format) {
      setFormat(available(saved.format) ? saved.format : '')
      setLanguage(saved.language)
    } else if (saved.language !== language) {
      setLanguage(saved.language)
    } else if (preview) {
      const links = edits || review.selection.mapping || null
      setEdits(links)
      loadPreview(links)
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

  async function download(controller) {
    try {
      await downloadBoundWord(
        projectId,
        doc.id,
        template,
        doc.purposeKey ? doc.language : language,
        { signal: controller.signal, expectedActorId: actor },
        t,
      )
      return null
    } catch (err) {
      return err?.code || 'DOWNLOAD_FAILED'
    }
  }

  async function downloadAgain() {
    if (!doc.purposeKey || downloadBlock || active.current) return
    const controller = new AbortController()
    active.current = controller
    setDownloading(true)
    onDownloadIssue(null)
    const issue = await download(controller)
    if (controller.signal.aborted) return
    active.current = null
    setDownloading(false)
    onDownloadIssue(issue)
    if (!issue) fireDownloaded()
  }

  async function apply(withDownload) {
    if (!canConfirm || !confirmed || active.current || (withDownload && downloadBlock)) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    setDownloading(withDownload)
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
      if (
        result.documentId !== doc.id ||
        result.purposeKey !== format ||
        result.linkedHeadings !== preview.sections.filter((s) => s.nodeId).length
      )
        throw new Error()
      // A failed download never retries a completed, audited binding.
      const issue = withDownload ? await download(controller) : null
      if (!controller.signal.aborted) {
        if (withDownload && !issue) fireDownloaded()
        onApplied(result, issue)
      }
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
        setDownloading(false)
      }
    }
  }

  const needsRefresh = error?.applying || requiresRefresh(error)
  const coverButton = (
    <Button
      variant="ghost"
      className="-mr-[13px]"
      disabled={saving || loading || downloading}
      onClick={() => {
        setConfirmed(false)
        setCoverOpen(true)
      }}
    >
      {en ? 'Cover details' : 'Kapak bilgileri'}
    </Button>
  )
  const previewButton = (
    <Button
      variant="soft"
      data-testid="dc-preview"
      loading={loading}
      disabled={!format || saving}
      onClick={() => loadPreview()}
    >
      {edits ? (en ? 'Update preview' : 'Önizlemeyi güncelle') : en ? 'Preview' : 'Önizle'}
    </Button>
  )
  return (
    <article className="card dc-detail">
      <DocumentSummary projectId={projectId} doc={current} />
      <div className="dc-body">
        {output && (
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1"
            data-testid="dc-output-status"
          >
            <Badge tone={categories[output].tone}>{categories[output][lang]}</Badge>
            <p className="text-ui-text-2">
              {output === 'missing'
                ? en
                  ? 'No matching template is bound. A preview does not bind a template.'
                  : 'Eşleşen bir şablon bağlı değil. Önizleme şablonu bağlamaz.'
                : output === 'cover'
                  ? en
                    ? 'Complete the cover details. The Word draft may contain blank fields.'
                    : 'Kapak bilgilerini tamamlayın. Word taslağında boş alanlar olabilir.'
                  : en
                    ? 'The template and cover are complete for a Word draft. Export permissions still apply.'
                    : 'Word taslağı için şablon ve kapak tamam. İndirme yetkileri ayrıca kontrol edilir.'}
            </p>
          </div>
        )}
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
                    ? categories.text[lang]
                    : canPrepare
                      ? en
                        ? 'Open approval round'
                        : 'Açık onay turu'
                      : categories.blocked[lang]}
              </strong>
              {!current.purposeKey && (
                <p>
                  {canPrepare
                    ? en
                      ? 'Preview a template below. Withdrawing the round is a separate action.'
                      : 'Şablon seçip önizleyebilirsiniz. Önizleme açık turu değiştirmez.'
                    : reason}
                </p>
              )}
            </div>
          </div>
        )}
        {doc.purposeKey && (
          <>
            <Warnings doc={doc} />
            <div className="dc-between">
              {coverButton}
              <Button
                variant="soft"
                data-testid="dc-download"
                loading={downloading}
                disabled={!!downloadBlock}
                onClick={downloadAgain}
              >
                <OutcomeIcon an="indir" signal={downloaded} />
                {en ? 'Download Word draft' : 'Word taslağını indir'}
              </Button>
            </div>
            {downloadBlock && <p className="text-ui-warn">{downloadBlock}</p>}
            {downloadIssue && (
              <p role="alert" className="text-ui-err">
                {downloadMessage(downloadIssue, en)}
              </p>
            )}
          </>
        )}
        {!current.purposeKey && !freeText(current) && (!preview || !canPreview) && (
          <Warnings doc={current} preview={preview} />
        )}
        {canPreview && !needsRefresh && (
          <div className="dc-between">
            <StepTitle number={1}>{en ? 'Choose a template' : 'Şablon seçimi'}</StepTitle>
            {eligible && coverButton}
          </div>
        )}
        {!current.purposeKey && recommended && !preview && !needsRefresh && (
          <div className="dc-recommendation">
            <p className="font-semibold">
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
            {hasMapping && (
              <HeadingMapping
                focusRef={mappingTitle}
                projectId={projectId}
                preview={preview}
                mapping={mapping}
                disabled={saving || loading || !!reason}
                onChange={(next) => {
                  setEdits(next)
                  setConfirmed(false)
                }}
              />
            )}
            {edits ? (
              <div className="dc-between">
                <p className="font-medium text-ui-warn" role="status">
                  {en
                    ? 'Update the preview to check your changes.'
                    : 'Değişiklikleri görmek için önizlemeyi güncelleyin.'}
                </p>
                <Button
                  variant="ghost"
                  disabled={loading || saving}
                  onClick={() => {
                    setEdits(null)
                    setError(null)
                  }}
                >
                  {en ? 'Undo edits' : 'Değişiklikleri geri al'}
                </Button>
                {previewButton}
              </div>
            ) : (
              <OutputPreview preview={preview} hasMapping={hasMapping} focusRef={previewTitle} />
            )}
            {canPrepare && !preview.canWithdraw && (
              <p role="alert" className="text-ui-err">
                {message(preview.blockedReason, en) || reason}
              </p>
            )}
            {canPrepare && preview.canWithdraw && !needsRefresh && (
              <div className="dc-return">
                <strong>
                  {en ? 'Return to draft before applying' : 'Şablonu uygulamak için taslağa dönün'}
                </strong>
                <p>
                  {en
                    ? 'Withdrawal closes the round and notifies participants. The round stays in history. Review the updated draft before applying the template.'
                    : 'Geri çekme işlemi açık turu kapatır ve katılımcılara bildirim gönderir. Tur geçmişte kalır. Şablonu uygulamadan önce güncel taslağı yeniden kontrol edersiniz.'}
                </p>
                <Field label={en ? 'Reason for withdrawal' : 'Geri çekme gerekçesi'}>
                  <Input
                    value={withdrawal}
                    onChange={(e) => setWithdrawal(e.target.value)}
                    maxLength={1000}
                    disabled={saving}
                  />
                </Field>
                <Button
                  disabled={saving || loading || withdrawal.trim().length < 3}
                  onClick={returnToDraft}
                >
                  {en ? 'Withdraw round and return to draft' : 'Turu geri çek ve taslağa dön'}
                </Button>
              </div>
            )}
            {!edits && eligible && !reason && (
              <section className="dc-confirm">
                <StepTitle number={hasMapping ? 4 : 3}>
                  {en ? 'Confirm and export' : 'Onay ve dışa aktarım'}
                </StepTitle>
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
                {downloadBlock && <p className="text-ui-warn">{downloadBlock}</p>}
                <div className="dc-between">
                  <Button
                    variant={downloadBlock ? 'soft' : 'secondary'}
                    data-testid="dc-apply"
                    loading={saving && !downloading}
                    disabled={!confirmed || !canConfirm}
                    onClick={() => apply(false)}
                  >
                    {en ? 'Apply to document' : 'Dokümana uygula'}
                  </Button>
                  {!downloadBlock && (
                    <Button
                      variant="soft"
                      data-testid="dc-apply-download"
                      loading={downloading}
                      disabled={!confirmed || !canConfirm}
                      onClick={() => apply(true)}
                    >
                      <OutcomeIcon an="indir" signal={downloaded} />
                      {en ? 'Apply and download Word draft' : 'Uygula ve Word taslağını indir'}
                    </Button>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      {coverOpen &&
        createPortal(
          <WordCoverDialog
            projectId={projectId}
            doc={current}
            actor={actor}
            suggestedFormat={doc.purposeKey ? undefined : format}
            suggestedLanguage={language}
            onClose={() => setCoverOpen(false)}
            onSaved={coverSaved}
          />,
          document.body,
        )}
    </article>
  )
}

function CompatibilityCenter({ projectId, actor }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(null)
  const [round, setRound] = useState(0)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const [downloadFailure, setDownloadFailure] = useState(null)
  const [returned, setReturned] = useState(null)
  const refreshProject = useRefreshAfterImport(projectId)

  useEffect(() => {
    const controller = new AbortController()
    listDocumentCompatibility(projectId, { signal: controller.signal, expectedActorId: actor })
      .then(({ documents }) => {
        if (!controller.signal.aborted) setRows(documents)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailed(error)
      })
    return () => controller.abort()
  }, [projectId, actor, round])

  const [refreshed, armRefresh] = useSettledSignal(failed ? false : rows ? true : null)

  function reload(resume) {
    armRefresh()
    setReturned(resume?.id && resume.code ? resume : null)
    if (resume?.id) {
      setSelectedId(resume.id)
      setFilter('all')
      refreshProject()
    }
    setFailed(null)
    setRows(null)
    setReceipt(null)
    setDownloadFailure(null)
    setRound((value) => value + 1)
  }

  const needle = foldLoose(query).trim()
  const visible = rows?.filter(
    (doc) =>
      (filter === 'all' ||
        (filter === 'mine'
          ? doc.isOwner
          : category(doc) === filter || outputStatus(doc) === filter)) &&
      (!needle ||
        [doc.code, doc.title, doc.ownerName].some((value) => foldLoose(value).includes(needle))),
  )
  const firstReady = visible?.find((doc) => category(doc) === 'ready') || visible?.find(preparing)
  const selected = visible?.find((doc) => doc.id === selectedId) || firstReady || visible?.[0]
  const available = rows?.filter((doc) => category(doc) === 'ready').length || 0
  const rounds = rows?.filter(preparing).length || 0
  const first = rows?.find((doc) => category(doc) === 'ready') || rows?.find(preparing)
  const loading = !rows && !failed

  function onApplied(result, issue) {
    reload()
    if (issue) setDownloadFailure({ id: result.documentId, issue })
    setReceipt({ code: selected.code, count: result.linkedHeadings })
    setSelectedId(result.documentId)
    setFilter('all')
    refreshProject()
  }

  return (
    <div className="dc-center" data-testid="document-compatibility">
      <header className="gx-page-bar">
        <HeadingHelp title={t('shell.nav.wordTemplates')} help={t('dc.purpose')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">
            {t('shell.nav.wordTemplates')}
          </h1>
        </HeadingHelp>
        {rows?.length > 0 && (
          <span className="text-[13px] text-ui-text-2 max-sm:order-last max-sm:basis-full">
            {[
              (available > 0 || !rounds) &&
                `${available} ${en ? 'eligible for template binding' : 'şablon bağlamaya uygun'}`,
              rounds > 0 && `${rounds} ${en ? 'with open approval' : 'açık onay turu'}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
        {first && first.id !== selected?.id && (
          <Button
            variant="ghost"
            onClick={() => {
              setFilter('all')
              setQuery('')
              setSelectedId(first.id)
            }}
            disabled={saving}
          >
            {en ? 'Open first draft' : 'İlk taslağı aç'}
          </Button>
        )}
        <Button className="ml-auto" onClick={reload} disabled={saving || loading} data-icon-only="">
          <OutcomeIcon an="yenile" signal={refreshed} />
          {en ? 'Refresh' : 'Yenile'}
        </Button>
      </header>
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
      {loading && (
        <div className="card">
          <SkeletonRows label={en ? 'Loading documents' : 'Dokümanlar yükleniyor'} />
        </div>
      )}
      {failed && (
        <div className="card">
          <LoadError
            error={failed}
            title={en ? 'Could not load documents.' : 'Dokümanlar yüklenemedi.'}
            onRetry={reload}
          />
        </div>
      )}
      {rows?.length === 0 && (
        <EmptyState
          className="card"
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
              downloadIssue={downloadFailure?.id === selected.id ? downloadFailure.issue : null}
              onDownloadIssue={(issue) => setDownloadFailure(issue && { id: selected.id, issue })}
            />
          ) : (
            <EmptyState
              className="card"
              illustration="search"
              title={en ? 'No matching documents' : 'Eşleşen doküman yok'}
              action={
                <Button
                  onClick={() => {
                    setQuery('')
                    setFilter('all')
                  }}
                >
                  {en ? 'Clear filters' : 'Süzgeçleri temizle'}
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
