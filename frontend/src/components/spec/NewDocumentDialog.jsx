// ============================================================================
//  Yeni doküman — sabit iç kod, resmî numara ve doküman sınıfı ayrı alanlardır.
//  Sunucu şablonsuz dokümanın türünü custom alanından kurar. Projenin kendi türü
//  kartlardan seçilir veya çağıran belirtir.
//  Eksik alan düğmeyi kapatmaz: basınca ilk eksik alana gidilir, cümlesi orada çıkar.
//  Yanıtı gelmeyen istek yinelenmeden önce doküman listede aranır, ikincisi açılmaz.
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { IconDoc, IconMatrix } from '../common/Icons.jsx'
import { contentIcons } from './documentPurposeIcons.js'
import CloudLinkField from './CloudLinkField.jsx'
import { cloudAddress } from '../../utils/cloudDocument.js'
import NewDocumentPurpose, { periodMessage } from './NewDocumentPurpose.jsx'
import CreationField from '../creation/CreationField.jsx'
import { DEFAULT_DOCUMENT_CLASSES } from '../../context/documentClassification.js'
import { docName, relationLabel, relationSentence } from '../../utils/documentRelations.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { emitNotice } from '../../utils/notify.js'
import { Button, Field, Input } from '../ui/index.js'
import {
  createFreeOfficeDocument,
  createSpecDocument,
  listSpecDocuments,
  specErrorText,
} from '../../services/specDocumentsService.js'
import { hasReportPeriod } from '../../services/wordCoverService.js'
import ProjectDocumentType, { creatableTypes } from './ProjectDocumentType.jsx'
import { invalidateSpecDocuments } from './useSpecResources.js'
import UploadClearanceSelect from '../common/UploadClearanceSelect.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { corruptText, isCorruptError, packageState, rejectedText } from '../../utils/corruptFile.js'
import CmsDocumentNumber, { useCmsNumber } from './CmsDocumentNumber.jsx'
import OutlineStart from './OutlineStart.jsx'
import { outlineError, useOutlineStart } from './useOutlineStart.js'

const ascii = (s) =>
  String(s || '')
    .toLocaleUpperCase('en')
    .replace(/İ/g, 'I')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export { creatableTypes }

/** Kod önizlemesi: kısa kod (+ bileşen adı), çakışırsa -2, -3 (sunucudakiyle aynı kural). */
export function previewCode(type, componentName, documents, override = '') {
  if (override.trim()) return override.trim()
  if (!type) return ''
  let base = type.shortCode
  if (componentName) {
    const slug = ascii(componentName)
    if (slug) base = `${base}-${slug}`
  }
  const used = new Set((documents || []).map((d) => String(d.code).toUpperCase()))
  if (!used.has(base.toUpperCase())) return base
  for (let i = 2; i < 1000; i++) if (!used.has(`${base}-${i}`.toUpperCase())) return `${base}-${i}`
  return base
}

/** Sunucudakiyle aynı kısa kod kuralı (specDocuments.js SHORT_CODE_RE): harf / rakamla başlar, en çok 20. */
export const SHORT_CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}._-]{0,19}$/u
// Eski tasarım, analiz ve karma belgeler kendi türleriyle açılır.
export const CONTENT_KINDS = ['text', 'structured', 'requirement', 'test', 'cloud']
export { LINK_KINDS } from '../../utils/documentRelations.js'

/** Madde bağı kuracak açılış madde türüyle, öteki her açılış serbest dokümanla gelir. */
export function defaultContent(linkKind, reverse) {
  if (linkKind === 'verifies' && !reverse) return 'test'
  return ['satisfies', 'verifies'].includes(linkKind) ? 'requirement' : 'text'
}

// Projenin türleri bundan çoksa kart yerine seçim kutusu çizilir.
const MAX_TYPE_CARDS = 4

const emptyPurpose = (language) => ({
  key: '',
  language,
  period: { periodStart: '', periodEnd: '' },
})

const freeLabels = {
  tr: {
    format: 'Dosya Biçimi',
    docx: 'Word Dokümanı (.docx)',
    xlsx: 'Excel Çalışma Kitabı (.xlsx)',
    docxHint: 'Başlıklar, paragraflar ve görsellerle çalışın.',
    xlsxHint: 'Boş bir çalışma kitabında hücreler ve formüllerle çalışın.',
    docxOffline: 'GİTSİS metin alanında yazın, Word olarak indirin.',
    xlsxOffline: 'Boş dosyayı indirip Excel’de düzenleyin.',
    title: 'Serbest Doküman Olarak İçe Aktar',
    submit: 'İçe aktar',
    hint: 'Özgün dosya korunur ve serbest doküman olarak açılır.',
    importOffline: 'Özgün dosya saklanır. Dosyayı indirip düzenleyebilirsiniz.',
    invalid:
      'Dosya geçersiz veya desteklenmeyen içerik barındırıyor. Makro ve dış bağlantı içermeyen bir {ext} kopyası kaydedin.',
    limit: 'Dosya, boyut veya yapı sınırını aşıyor. Daha küçük bir dosya seçin.',
  },
  en: {
    format: 'File format',
    docx: 'Word document (.docx)',
    xlsx: 'Excel workbook (.xlsx)',
    docxHint: 'Write with headings, paragraphs and images.',
    xlsxHint: 'Start with a blank workbook for cells and formulas.',
    docxOffline: 'Write in GİTSİS and download as Word.',
    xlsxOffline: 'Download the blank file and edit it in Excel.',
    title: 'Import as a free-form document',
    submit: 'Import',
    hint: 'The original file is preserved and opens as a free-form document.',
    importOffline: 'The original file is stored. You can download and edit it.',
    invalid:
      'The file is invalid or contains unsupported content. Save a new {ext} copy without macros or external links.',
    limit: 'The file exceeds the size or structure limit. Choose a smaller file.',
  },
}

const formatIcons = { docx: IconDoc, xlsx: IconMatrix }

function FormatChoice({ labels, value, onChange, disabled, officeAvailable }) {
  const id = useId()
  return (
    <fieldset disabled={disabled} className="min-w-0" data-testid="new-doc-format">
      <legend className="mb-1.5 text-xs font-semibold text-ui-text-2">{labels.format}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(formatIcons).map(([format, Icon]) => (
          <label key={format} className={choiceClass(value === format)}>
            <Icon size={18} />
            <span id={`${id}-${format}`} className="text-[13px] font-semibold">
              {labels[format]}
            </span>
            <input
              type="radio"
              name="officeFormat"
              value={format}
              checked={value === format}
              onChange={() => onChange(format)}
              aria-labelledby={`${id}-${format}`}
              aria-describedby={`${id}-${format}-hint`}
              data-testid={`new-doc-format-${format}`}
            />
            <span
              id={`${id}-${format}-hint`}
              className="col-span-full text-xs leading-snug text-ui-text-2"
            >
              {labels[format + (officeAvailable === false ? 'Offline' : 'Hint')]}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function choiceClass(selected) {
  return `grid min-w-0 cursor-pointer grid-cols-[auto_1fr_auto] content-start items-center gap-x-1.5 gap-y-1 rounded-lg border px-2.5 py-2 transition-colors focus-within:ring-2 focus-within:ring-ui-accent focus-within:ring-offset-1 ${
    selected
      ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
      : 'border-ui-field bg-ui-surface text-ui-text hover:bg-ui-surface-2'
  }`
}

function Choice({ value, checked, onChange, testId, icon: Icon, title, note, hint, wide }) {
  return (
    <label className={choiceClass(checked) + (wide ? ' sm:col-span-2' : '')}>
      <Icon size={16} />
      <span className="text-[13px] font-semibold [overflow-wrap:anywhere]">
        {title} {note && <span className="font-mono font-normal text-ui-text-2">{note}</span>}
      </span>
      <input
        type="radio"
        name="content"
        value={value}
        checked={checked}
        onChange={onChange}
        data-testid={testId}
      />
      {hint && (
        <span className="col-span-full line-clamp-3 text-xs leading-snug text-ui-text-2">
          {hint}
        </span>
      )}
    </label>
  )
}

function ChoiceGroup({ title, children }) {
  const id = useId()
  const cards = <div className="grid gap-2 sm:grid-cols-2">{children}</div>
  if (!title) return cards
  return (
    <div role="group" aria-labelledby={id} className="mb-3 last:mb-0">
      <p id={id} className="mb-1 text-xs text-ui-text-2">
        {title}
      </p>
      {cards}
    </div>
  )
}

function Missing({ children }) {
  if (!children) return null
  return (
    <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
      {children}
    </p>
  )
}

// Yanıt gelmediyse istek sunucuda tamamlanmış olabilir. Vekil sunucunun hata sayfasında kod yoktur.
const unanswered = (err) =>
  !err?.cancelled &&
  (err?.status
    ? err.status > 501 && !err.code
    : ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK'].includes(err?.code))

const plain = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim()

/** Yanıtsız kalan denemelerden birinin açtığı doküman: aynı kişi, aynı ad, aynı kod kökü. */
async function findSent(projectId, { known, sent, userId }) {
  const list = await listSpecDocuments(projectId)
  // Kod doluysa sunucu sonuna -2, -3 ekler.
  const root = (code) => String(code).replace(/-\d+$/, '')
  return (list?.data || []).find(
    (d) =>
      !known.has(d.id) &&
      (!userId || d.createdBy === userId) &&
      sent.some(
        (x) => plain(x.title) === plain(d.title) && [d.code, root(d.code)].includes(x.code),
      ),
  )
}

/**
 * Addan kısa kod önerisi: sözcüklerin baş harfleri ("Sistem Gereksinimleri" -> "SG"); tek sözcükte
 * ilk üç harf. Türkçe büyük harfe katlanır; en çok 6 karakter.
 */
export function suggestShortCode(name) {
  const words = String(name || '')
    .toLocaleUpperCase('tr-TR')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
  if (!words.length) return ''
  if (words.length === 1) return Array.from(words[0]).slice(0, 3).join('')
  return words
    .map((w) => Array.from(w)[0])
    .join('')
    .slice(0, 6)
}

export default function NewDocumentDialog({ freeWordFile = null, freeExcelFile = null, ...props }) {
  // Keep the number, allocation and classification scoped to the selected file.
  const file = freeExcelFile ?? freeWordFile
  const format = freeExcelFile ? 'xlsx' : 'docx'
  const key = file
    ? JSON.stringify([props.projectId, format, file.name, file.size, file.lastModified])
    : 'new'
  return <DocumentDraft key={key} {...props} importFile={file} importFormat={format} />
}

function DocumentDraft({
  open,
  onClose,
  projectId,
  types,
  documents,
  officeAvailable,
  classificationPolicy = null,
  startTemplate = false,
  initialTemplateFile = null,
  importFile,
  importFormat,
  // Eski adlar (typeKey / parentId) ve SpecDocuments'ın bugünkü adları (defaultTypeKey / defaultParentId).
  typeKey: typeKeyProp = '',
  parentId: parentIdProp = '',
  defaultTypeKey = '',
  defaultParentId = '',
  linkTo = null,
  position = null,
  onCreated,
}) {
  const { t, lang } = useLang()
  const { currentUser } = useSafeAuth()
  const labels = freeLabels[lang]
  const ImportIcon = formatIcons[importFormat]
  const formId = useId()
  const titleInput = useRef(null)
  const codeInput = useRef(null)
  const classBox = useRef(null)
  const cloudInput = useRef(null)
  const periodStartInput = useRef(null)
  const periodEndInput = useRef(null)
  const outlineBox = useRef(null)
  const numberBox = useRef(null)
  const errorBox = useRef(null)
  const fixedClass = useRef(null)
  const [cloudUrl, setCloudUrl] = useState('')
  const policy = classificationPolicy ?? DEFAULT_DOCUMENT_CLASSES
  const levels = Array.isArray(policy.levels)
    ? CLEARANCE_LEVELS.filter((level) => policy.levels.includes(level))
    : []
  const [clearanceLevel, setClearanceLevel] = useState(policy.defaultLevel)
  const levelAllowed = levels.includes(clearanceLevel)
  const wantedParentId = parentIdProp || defaultParentId
  // Türü çağıran belirttiyse kartlar çizilmez. Belirtmediyse projenin türleri de seçilebilir.
  const givenTypeKey = typeKeyProp || defaultTypeKey
  const [projectType, setProjectType] = useState(null) // { key, name }
  const [goneType, setGoneType] = useState('')
  const usable = useMemo(
    () => (importFile ? [] : creatableTypes(types, documents)),
    [importFile, types, documents],
  )
  const wantedTypeKey = givenTypeKey || projectType?.key
  const legacyType = usable.find((type) => type.key === wantedTypeKey) || null
  const ownTypes = givenTypeKey ? [] : usable
  const startName = importFile?.name.replace(/\.(?:docx|xlsx)$/i, '').trim() || ''
  const [name, setName] = useState('')
  const [shortCode, setShortCode] = useState('')
  const [codeTouched, setCodeTouched] = useState(false)
  const [authoringPurpose, setAuthoringPurpose] = useState('text')
  const [purpose, setPurpose] = useState(() => emptyPurpose(lang))
  const [format, setFormat] = useState('docx')
  const content = importFile ? 'text' : authoringPurpose
  const chooseContent = !legacyType && !importFile
  const cloud = chooseContent && content === 'cloud'
  const freeDocument = !legacyType && content === 'text'
  const spreadsheet = freeDocument && (importFile ? importFormat : format) === 'xlsx'
  const purposeKey = chooseContent && !cloud && content !== 'text' ? purpose.key : ''
  const manualStart = chooseContent && !cloud && !spreadsheet && !purposeKey
  const [pausedNumber, setPausedNumber] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [asked, setAsked] = useState('') // düğmeye basınca eksik çıkan alan
  const sending = useRef(false)
  const attempts = useRef(null) // yanıtsız kalan istekler: { known, sent, userId }

  const linkKind = linkTo?.kind || ''
  const reverseLink = !!linkTo?.reverse
  const draftKey = JSON.stringify([projectId, linkKind, reverseLink])
  const activeDraft = useRef(null)
  useEffect(
    () => () => {
      activeDraft.current = null
    },
    [],
  )
  const outline = useOutlineStart({
    open: open && chooseContent && !spreadsheet && !cloud,
    projectId,
    draftKey,
    level: clearanceLevel,
    startTemplate,
    initialFile: initialTemplateFile,
  })
  useEffect(() => {
    if (!open) {
      activeDraft.current = null
      return
    }
    // Politika yenilendiğinde açık taslağın sınıfını kendiliğinden değiştirme.
    if (activeDraft.current === draftKey) return
    activeDraft.current = draftKey
    sending.current = false
    attempts.current = null
    setName(startName)
    setCloudUrl('')
    setShortCode(suggestShortCode(startName))
    setCodeTouched(false)
    setFormat('docx')
    setProjectType(null)
    setGoneType('')
    setAuthoringPurpose(defaultContent(linkKind, reverseLink))
    setPurpose(emptyPurpose(lang))
    setClearanceLevel(policy.defaultLevel)
    setAsked('')
    setError('')
    setBusy(false)
  }, [open, draftKey, linkKind, reverseLink, policy.defaultLevel, lang, startName])
  // Seçili tür bu arada silinmiş, kapatılmış veya kullanılmış olabilir. Sessizce başka türe geçilmez.
  useEffect(() => {
    if (!open || busy || !projectType || legacyType) return
    setGoneType(projectType.name)
    setProjectType(null)
  }, [open, busy, projectType, legacyType])
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])

  const onName = (value) => {
    setName(value)
    if (!codeTouched) setShortCode(suggestShortCode(value))
  }
  const chooseType = (key) => {
    setProjectType(usable.find((type) => type.key === key) || null)
    setGoneType('')
    setError('')
  }
  const chooseKind = (kind) => {
    chooseType('')
    setAuthoringPurpose(kind)
    setFormat('docx')
    setPurpose({ ...purpose, key: '' })
  }

  // Keep link tokens out of titles and codes. These defaults only apply to the cloud card.
  const defaultName = cloud ? t('spec.cloud.defaultName') : ''
  const defaultCode = cloud ? (lang === 'tr' ? 'BULUT' : 'CLOUD') : ''
  const trimmedName = name.trim() || defaultName
  const code = shortCode.trim() || defaultCode
  const codeValid = SHORT_CODE_RE.test(code)
  const badCode = Boolean(!legacyType && code && !codeValid)
  const target = linkTo?.documentId
    ? (documents || []).find((d) => d.id === linkTo.documentId) || null
    : null
  const preview = legacyType
    ? previewCode(legacyType, null, documents)
    : codeValid
      ? previewCode({ shortCode: code }, null, documents)
      : ''
  const requestedCode = legacyType?.shortCode || code
  const numbered = preview && preview !== requestedCode
  const newDocLabel = docName({
    code: preview,
    title: trimmedName || legacyType?.name || t('dmap.newDoc'),
  })
  const numberActive = levelAllowed && !cloud
  const numbering = useCmsNumber({
    open: open && numberActive,
    projectId,
    level: clearanceLevel,
    shortCode: requestedCode,
  })
  // Sınıf geçersizken veya bulut kartı seçiliyken CMS durur ve elle girilen numara sıfırlanır. Aynı
  // taslakta yalnız numarayı geri yükle. Tahsis yeni sınıfla tekrar doğrulanmalıdır.
  useEffect(() => {
    if (!open || (pausedNumber && pausedNumber.draftKey !== draftKey)) {
      if (pausedNumber) setPausedNumber(null)
    } else if (!numberActive) {
      if (numbering.typed && !pausedNumber) {
        setPausedNumber({ draftKey, value: numbering.number })
      }
    } else if (pausedNumber && numbering.status !== 'loading' && !numbering.failed) {
      if (numbering.number !== pausedNumber.value) numbering.change(pausedNumber.value)
      setPausedNumber(null)
    }
  }, [open, draftKey, numberActive, numbering, pausedNumber])
  const restoring = Boolean(pausedNumber && numberActive && !numbering.failed)

  // Formdaki sırayla ilk eksik alan. Kendi uyarısı zaten görünen alanın cümlesi boştur.
  let problem = null
  const need = (place, message, box, find = 'input, select') => {
    problem ??= { place, message, box, find }
  }
  if (!legacyType) {
    if (!trimmedName) need('name', t('creation.enterName'), titleInput)
    else if (trimmedName.length > 120) need('name', t('creation.shortenName'), titleInput)
    if (!codeValid) need('code', code ? '' : t('creation.enterCode'), codeInput)
  }
  if (!levelAllowed) need('class', '', classBox, 'select, button')
  if (cloud) {
    if (!cloudAddress(cloudUrl)) {
      need('cloud', cloudUrl ? '' : t('spec.cloud.invalid'), cloudInput)
    }
  } else {
    if (purposeKey === 'tdk38' && !hasReportPeriod(purpose.period)) {
      const field = purpose.period.periodStart ? periodEndInput : periodStartInput
      need('period', periodMessage(lang, purpose.period), field)
    }
    if (manualStart && !outline.valid) {
      if (!outline.file && !outline.sourceId) {
        const key = outline.mode === 'word' ? 'pickOutlineFile' : 'pickOutlineDoc'
        need('outline', t('spec.new.' + key), outlineBox)
      } else if (outline.loading || outline.preview?.error || outline.above) {
        need('outline', '', outlineBox)
      } else if (outline.count) {
        need('outline', t('spec.new.emptyOutlineRow'), outlineBox, '[aria-invalid="true"]')
      } else {
        need('outline', t('spec.new.pickOutlineRow'), outlineBox, '[type="checkbox"]')
      }
    }
    // Ayarlar okunurken gönderilebilir: CMS numarası gerekiyorsa sunucu doküman açmadan bildirir.
    if (!numbering.canSave && numbering.status !== 'loading') {
      need('number', '', numberBox, 'input, button')
    }
  }
  const missing = (place) => asked === place && problem?.place === place
  const message = (place) => (missing(place) ? problem.message : '')

  const goTo = ({ box, find }) => {
    const all = box.current?.matches(find) ? [box.current] : box.current?.querySelectorAll(find)
    const field = Array.from(all || []).find((el) => !el.disabled)
    field?.scrollIntoView?.({ block: 'center' })
    field?.focus({ preventScroll: true })
  }

  const finish = (doc, earlier) => {
    // The preview only knows visible codes. Retired codes and concurrent saves
    // can cause the server to assign a different suffix.
    if (activeDraft.current === draftKey) {
      if (earlier) {
        emitNotice('spec.new.foundEarlier', 'success', { title: doc.title })
      } else if (doc?.code?.startsWith(`${requestedCode}-`)) {
        emitNotice('spec.new.numbered', 'success', { base: requestedCode, code: doc.code })
      } else if (!importFile) {
        emitNotice('spec.new.done', 'success')
      }
    }
    onCreated?.(doc, { position, linkTo })
  }

  const submit = async (e) => {
    e?.preventDefault()
    // Çift tıklamanın ikincisi düğme kapanmadan gelir. Bu işaret onu da durdurur.
    if (sending.current || !levels.length || restoring) return
    if (problem) {
      setAsked(problem.place)
      goTo(problem)
      return
    }
    sending.current = true
    setBusy(true)
    setAsked('')
    setError('')
    const stop = (text) => {
      if (activeDraft.current !== draftKey) return
      sending.current = false
      setBusy(false)
      setError(text)
    }
    if (importFile && (await packageState(importFile)) === 'corrupt') {
      stop(corruptText(t, importFile.name))
      return
    }
    // Sunucu custom.content değerini DocumentType.authoringPurpose olarak kaydeder.
    const body = legacyType
      ? { typeKey: legacyType.key, title: trimmedName || legacyType.name }
      : { custom: { name: trimmedName, shortCode: code, content } }
    if (spreadsheet) body.officeFormat = 'xlsx'
    if (purposeKey) {
      body.purposeKey = purposeKey
      body.purposeLanguage = purpose.language
      if (purposeKey === 'tdk21') body.tadNumbering = 'categorized'
      if (purposeKey === 'tdk38') body.purposePeriod = purpose.period
    }
    if (wantedParentId && (documents || []).some((d) => d.id === wantedParentId))
      body.parentDocumentId = wantedParentId
    if (cloud) body.cloudUrl = cloudAddress(cloudUrl).href
    else Object.assign(body, numbering.body)
    body.clearanceLevel = clearanceLevel
    if (linkTo?.documentId && linkTo?.kind)
      body.linkTo = {
        documentId: linkTo.documentId,
        kind: linkTo.kind,
        ...(linkTo.kind === 'other' ? { customName: linkTo.customName } : {}),
        ...(reverseLink ? { reverse: true } : {}),
      }
    const send = async (data) => {
      const doc = importFile
        ? await createFreeOfficeDocument(projectId, data, importFile)
        : manualStart && outline.mode !== 'blank'
          ? await outline.save(data)
          : await createSpecDocument(projectId, data)
      if (purposeKey && doc?.purposeKey !== purposeKey) {
        // The server may predate purpose support. The document already exists,
        // so finish this dialog and never invite a repeat submission.
        emitNotice('toast.raw', 'warning', {
          text: t('spec.s.theDocumentWasCreatedButThe'),
        })
      }
      return doc
    }
    const earlier = attempts.current
    let doc = null
    let found = null
    try {
      if (!earlier) doc = await send(body)
      else {
        found = await findSent(projectId, earlier)
        try {
          // Önceki istek hâlâ sürüyorsa ikisi aynı kodu alamaz, ikinci doküman oluşmaz.
          if (!found) doc = await send({ ...body, code: preview })
        } catch (err) {
          found = await findSent(projectId, earlier)
          if (!found && err?.code !== 'CODE_IN_USE') throw err
          // Kodu görünmeyen veya silinmiş bir doküman tutuyor. Sıradakini sunucu verir.
          if (!found) doc = await send(body)
        }
      }
    } catch (err) {
      if (unanswered(err)) {
        const { known, sent } = earlier || {
          known: new Set((documents || []).map((d) => d.id)),
          sent: [],
        }
        const title = body.title || trimmedName
        attempts.current = {
          known,
          sent: [...sent, { title, code: requestedCode }],
          userId: currentUser?.id,
        }
        doc = await findSent(projectId, attempts.current).catch(() => null)
        if (!doc) {
          invalidateSpecDocuments(projectId)
          stop(t('spec.new.noAnswer'))
          return
        }
      } else if (importFile && err?.code === 'EXTRACT_LIMIT') {
        stop(labels.limit)
        return
      } else if (importFile && isCorruptError(err)) {
        stop(corruptText(t, importFile.name))
        return
      } else if (
        importFile &&
        ['EURO_INVALID_XLSX', 'EURO_INVALID_DOCX', 'INVALID_FILE_TYPE'].includes(err?.code)
      ) {
        stop(rejectedText(t, err.data) || labels.invalid.replace('{ext}', '.' + importFormat))
        return
      } else {
        const numberError = numbering.error(err)
        if (numberError && activeDraft.current === draftKey) {
          setAsked('number')
          // Pencere açıldıktan sonra CMS açılmış olabilir. Numara alanı yeni ayarla çizilir.
          if (!numbering.cms) numbering.reload()
        }
        stop(outlineError(err, t) || numberError || specErrorText(err, t))
        return
      }
    }
    finish(found || doc, Boolean(found))
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={importFile ? labels.title : lang === 'tr' ? 'Yeni Doküman' : t('creation.document')}
      fitChanges
      maxWidth="max-w-xl"
      persistent
      dirty={name.trim() !== startName || Boolean(cloudUrl.trim())}
      footer={
        <>
          <Button
            variant="primary"
            type="submit"
            form={formId}
            loading={busy}
            disabled={!levels.length || restoring}
            data-testid="new-doc-submit"
          >
            {cloud ? t('spec.cloud.add') : importFile ? labels.submit : t('proj.create')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={submit}
        noValidate
        className="space-y-3"
        data-testid="new-doc-form"
      >
        {importFile && (
          <div
            className="space-y-1 rounded-md bg-ui-surface-2 px-3 py-2 text-sm text-ui-text"
            data-testid={spreadsheet ? 'new-doc-free-excel' : 'new-doc-free-word'}
            data-office-format={importFormat}
          >
            <div className="flex items-center gap-2 font-semibold">
              <ImportIcon size={18} />
              {labels[importFormat]}
            </div>
            <bdi className="block [overflow-wrap:anywhere]">{importFile.name}</bdi>
            <p className="text-xs leading-relaxed text-ui-text-2" role="status">
              {officeAvailable === false ? labels.importOffline : labels.hint}
            </p>
          </div>
        )}
        <Field
          label={
            <>
              {t('creation.documentName')}
              {!legacyType && !cloud && <span aria-hidden="true"> *</span>}
            </>
          }
          error={message('name')}
        >
          <Input
            ref={titleInput}
            value={name}
            disabled={busy}
            required={!legacyType && !cloud}
            onChange={(e) => onName(e.target.value)}
            maxLength={120}
            placeholder={legacyType?.name || defaultName || t('spec.new.namePh')}
            data-testid="new-doc-title"
          />
        </Field>
        {legacyType && givenTypeKey && (
          <p className="text-xs text-ui-text-3" data-testid="new-doc-legacy-type">
            {t('creation.legacy', { type: `${legacyType.name} (${legacyType.shortCode})` })}
          </p>
        )}
        <div className={legacyType ? '' : 'grid gap-3 min-[440px]:grid-cols-2'}>
          {!legacyType && (
            <CreationField
              label={t('spec.new.shortCode')}
              help={t('creation.codeHelp')}
              required={!cloud}
            >
              <Input
                ref={codeInput}
                value={shortCode}
                onChange={(e) => {
                  setCodeTouched(true)
                  setShortCode(e.target.value.toLocaleUpperCase('tr-TR'))
                }}
                maxLength={20}
                required={!cloud}
                placeholder={defaultCode}
                disabled={busy}
                aria-invalid={badCode || missing('code')}
                aria-describedby={
                  badCode || missing('code')
                    ? `${formId}-code-error`
                    : preview
                      ? `${formId}-code-preview`
                      : undefined
                }
                className="font-mono uppercase"
                data-testid="new-doc-shortcode"
              />
            </CreationField>
          )}
          <CreationField
            label={t('creation.class')}
            help={t(levels.length === 1 ? 'creation.fixedClassHelp' : 'creation.classHelp')}
          >
            {levels.length === 1 ? (
              <output
                ref={fixedClass}
                tabIndex={-1}
                data-testid="new-doc-clearance"
                aria-label={t('creation.class')}
                className="ui-focus flex h-8 items-center rounded-md bg-ui-surface-2 px-2.5 text-[13px] font-semibold text-ui-text"
              >
                {clearanceDisplay(levels[0], t)}
              </output>
            ) : (
              <span ref={classBox} className="contents">
                <UploadClearanceSelect
                  levels={levels}
                  value={clearanceLevel}
                  onChange={setClearanceLevel}
                  disabled={busy || !levels.length}
                  testId="new-doc-clearance"
                  className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
                />
              </span>
            )}
          </CreationField>
        </div>
        {!levelAllowed && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-ui-err">
            {t(levels.length ? 'creation.reselect' : 'creation.unavailable')}
            {levels.length === 1 && (
              <span ref={classBox} className="contents">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    fixedClass.current?.focus()
                    setClearanceLevel(levels[0])
                  }}
                >
                  {lang === 'tr'
                    ? `“${clearanceDisplay(levels[0], t)}” Derecesini Kullan`
                    : t('creation.useClass', { label: clearanceDisplay(levels[0], t) })}
                </Button>
              </span>
            )}
          </div>
        )}
        {(badCode || missing('code')) && (
          <p id={`${formId}-code-error`} role="alert" className="text-xs text-ui-err">
            {badCode ? t('spec.new.shortCode.invalid') : message('code')}
          </p>
        )}
        {preview && (
          <p
            id={`${formId}-code-preview`}
            className="text-xs text-ui-text-2"
            aria-live="polite"
            aria-atomic="true"
            data-testid="new-doc-code-preview"
          >
            {numbered
              ? t('spec.new.codeInUse', { base: requestedCode })
              : t('spec.new.codePreview') + ':'}{' '}
            <code className="font-semibold text-ui-text [overflow-wrap:anywhere]">{preview}</code>
          </p>
        )}
        {!importFile && !(givenTypeKey && legacyType) && (
          <fieldset disabled={busy} className="min-w-0">
            <legend className="mb-1.5 text-xs font-semibold text-ui-text-2">
              {t('spec.new.what')}
            </legend>
            {goneType && (
              <p role="status" className="mb-2 text-xs text-ui-warn">
                {t('spec.new.typeGone', { name: goneType })}
              </p>
            )}
            {ownTypes.length > MAX_TYPE_CARDS ? (
              <div className="mb-3">
                <ProjectDocumentType
                  types={ownTypes}
                  value={projectType?.key || ''}
                  onChange={chooseType}
                  disabled={busy}
                />
              </div>
            ) : (
              ownTypes.length > 0 && (
                <ChoiceGroup title={t('spec.new.ownTypes')}>
                  {ownTypes.map((type) => (
                    <Choice
                      key={type.key}
                      value={`type:${type.key}`}
                      checked={projectType?.key === type.key}
                      onChange={() => chooseType(type.key)}
                      testId={`new-doc-type-${type.key}`}
                      icon={IconDoc}
                      title={type.name}
                      note={type.shortCode}
                      hint={type.description}
                    />
                  ))}
                </ChoiceGroup>
              )
            )}
            <ChoiceGroup title={ownTypes.length > 0 && t('spec.new.readyTypes')}>
              {CONTENT_KINDS.map((kind) => (
                <Choice
                  key={kind}
                  value={kind}
                  checked={!projectType && authoringPurpose === kind}
                  onChange={() => chooseKind(kind)}
                  testId={`new-doc-content-${kind}`}
                  icon={contentIcons[kind]}
                  title={t(`spec.new.content.${kind}`)}
                  hint={t(`spec.new.content.${kind}.help`)}
                  wide={kind === 'cloud'}
                />
              ))}
            </ChoiceGroup>
          </fieldset>
        )}
        {cloud && (
          <div>
            <CloudLinkField
              inputRef={cloudInput}
              value={cloudUrl}
              onChange={(e) => setCloudUrl(e.target.value)}
              disabled={busy}
            />
            <Missing>{message('cloud')}</Missing>
          </div>
        )}
        {chooseContent && content === 'text' && (
          <FormatChoice
            labels={labels}
            officeAvailable={officeAvailable}
            value={format}
            onChange={(next) => {
              setFormat(next)
              setError('')
            }}
            disabled={busy}
          />
        )}
        {chooseContent && content !== 'text' && !cloud && (
          <div>
            <NewDocumentPurpose
              content={authoringPurpose}
              value={purpose}
              onChange={setPurpose}
              startRef={periodStartInput}
              endRef={periodEndInput}
              disabled={busy}
            />
            <Missing>{message('period')}</Missing>
          </div>
        )}
        {purposeKey === 'tdk21' && (
          <p className="text-xs text-ui-text-2">{t('spec.s.underTestDescriptionsAddACategory')}</p>
        )}
        {manualStart && (
          <div ref={outlineBox}>
            <OutlineStart model={outline} documents={documents} disabled={busy} />
            <Missing>{message('outline')}</Missing>
          </div>
        )}
        {numberActive &&
          (numbering.cms || numbering.failed ? (
            <div ref={numberBox} className="space-y-1.5" data-testid="new-doc-more">
              {!numbering.canSave && (
                <p
                  // Aynı cümle eksik alan uyarısına dönünce ekran okuyucu yeniden okusun.
                  key={missing('number') ? 'missing' : 'rule'}
                  role={missing('number') ? 'alert' : undefined}
                  className={`text-xs ${missing('number') ? 'font-medium text-ui-err' : 'text-ui-text-2'}`}
                >
                  {t(numbering.failed ? 'spec.new.numberUnread' : 'spec.new.numberRule')}
                </p>
              )}
              <CmsDocumentNumber model={numbering} disabled={busy} label={t('cms.label')} />
            </div>
          ) : (
            <details className="space-y-2" data-testid="new-doc-more">
              <summary className="ui-focus cursor-pointer rounded text-xs font-semibold text-ui-text-2">
                {t('spec.new.more')}
              </summary>
              <CmsDocumentNumber model={numbering} disabled={busy} label={t('cms.label')} />
            </details>
          ))}
        {linkTo?.documentId && target && (
          <p
            className="text-xs text-ui-text-2 [overflow-wrap:anywhere]"
            data-testid="new-doc-link-note"
          >
            {!reverseLink &&
              t('creation.link', {
                doc: `${target.code} ${target.title}`,
                kind: relationLabel(t, linkTo),
              })}
            <span className="block">
              {relationSentence(
                t,
                linkTo,
                reverseLink ? docName(target) : newDocLabel,
                reverseLink ? newDocLabel : docName(target),
              )}
            </span>
          </p>
        )}
        {error && (
          <p
            ref={errorBox}
            role="alert"
            data-testid="new-doc-error"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
