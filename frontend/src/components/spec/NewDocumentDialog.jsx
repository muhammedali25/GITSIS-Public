// ============================================================================
//  Yeni doküman — sabit iç kod, resmî numara ve doküman sınıfı ayrı alanlardır.
//  Sunucu şablonsuz dokümanın türünü custom alanından kurar. Eski çağıranlar
//  oluşturulabilir bir tür belirtebilir. Doğrulama bağında ilk seçim testtir.
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { IconDoc, IconMatrix } from '../common/Icons.jsx'
import { contentIcons } from './documentPurposeIcons.js'
import NewDocumentPurpose, { periodMessage } from './NewDocumentPurpose.jsx'
import CreationField from '../creation/CreationField.jsx'
import { DEFAULT_DOCUMENT_CLASSES } from '../../context/documentClassification.js'
import { docName, relationLabel, relationSentence } from '../../utils/documentRelations.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { Button, Field, Input } from '../ui/index.js'
import {
  createFreeOfficeDocument,
  createSpecDocument,
  specErrorText,
} from '../../services/specDocumentsService.js'
import { hasReportPeriod } from '../../services/wordCoverService.js'
import { isDedicatedType, isListedType } from '../../utils/docTypeFeatures.js'
import UploadClearanceSelect from '../common/UploadClearanceSelect.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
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

/**
 * Oluşturulabilir tipler (sözleşme §2.2: GENERATED_TYPE / NOT_REPEATABLE / INACTIVE). V6: seçicide
 * yalnız listelenen tipler (features.listed; rol varsayılanı rapor ve üretilen tiplerde kapalı).
 * Üretilen tip sunucuda her durumda reddedildiği için `generated` ayrıca elenir.
 */
export function creatableTypes(types, documents) {
  return (types || []).filter(
    (ty) =>
      ty.isActive !== false &&
      !ty.generated &&
      isListedType(ty) &&
      // Belgeye özel (şablonsuz oluşturulan) tip başka belgeye seçilemez.
      !isDedicatedType(ty) &&
      (ty.repeatable || !(documents || []).some((d) => d.typeKey === ty.key)),
  )
}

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
export const CONTENT_KINDS = ['requirement', 'test', 'structured', 'text']
export { LINK_KINDS } from '../../utils/documentRelations.js'

const emptyPurpose = (language) => ({
  key: '',
  language,
  period: { periodStart: '', periodEnd: '' },
})

const freeLabels = {
  tr: {
    name: 'Serbest Doküman',
    help: 'Word dokümanı veya Excel çalışma kitabı oluşturun.',
    format: 'Dosya Biçimi',
    docx: 'Word Dokümanı (.docx)',
    xlsx: 'Excel Çalışma Kitabı (.xlsx)',
    docxHint: 'Başlıklar, paragraflar ve görsellerle çalışın.',
    xlsxHint: 'Boş bir çalışma kitabında hücreler ve formüllerle çalışın.',
    title: 'Serbest Doküman Olarak İçe Aktar',
    submit: 'İçe Aktar',
    hint: 'Özgün dosya korunur ve serbest doküman olarak açılır.',
    invalid:
      'Dosya geçersiz veya desteklenmeyen içerik barındırıyor. Makro ve dış bağlantı içermeyen bir {ext} kopyası kaydedin.',
    limit: 'Dosya, boyut veya yapı sınırını aşıyor. Daha küçük bir dosya seçin.',
  },
  en: {
    name: 'Free-form document',
    help: 'Create a Word document or an Excel workbook.',
    format: 'File format',
    docx: 'Word document (.docx)',
    xlsx: 'Excel workbook (.xlsx)',
    docxHint: 'Write with headings, paragraphs and images.',
    xlsxHint: 'Start with a blank workbook for cells and formulas.',
    title: 'Import as a free-form document',
    submit: 'Import',
    hint: 'The original file is preserved and opens as a free-form document.',
    invalid:
      'The file is invalid or contains unsupported content. Save a new {ext} copy without macros or external links.',
    limit: 'The file exceeds the size or structure limit. Choose a smaller file.',
  },
}

const formatIcons = { docx: IconDoc, xlsx: IconMatrix }

function FormatChoice({ labels, value, onChange, disabled }) {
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
              {labels[format + 'Hint']}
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
  const labels = freeLabels[lang]
  const ImportIcon = formatIcons[importFormat]
  const formId = useId()
  const titleInput = useRef(null)
  const codeInput = useRef(null)
  const periodStartInput = useRef(null)
  const periodEndInput = useRef(null)
  const fixedClass = useRef(null)
  const policy = classificationPolicy ?? DEFAULT_DOCUMENT_CLASSES
  const levels = Array.isArray(policy.levels)
    ? CLEARANCE_LEVELS.filter((level) => policy.levels.includes(level))
    : []
  const [clearanceLevel, setClearanceLevel] = useState(policy.defaultLevel)
  const levelAllowed = levels.includes(clearanceLevel)
  const wantedTypeKey = importFile ? '' : typeKeyProp || defaultTypeKey
  const wantedParentId = parentIdProp || defaultParentId
  const legacyType = useMemo(
    () =>
      wantedTypeKey
        ? creatableTypes(types, documents).find((o) => o.key === wantedTypeKey) || null
        : null,
    [types, documents, wantedTypeKey],
  )
  const [name, setName] = useState('')
  const [shortCode, setShortCode] = useState('')
  const [codeTouched, setCodeTouched] = useState(false)
  const [authoringPurpose, setAuthoringPurpose] = useState('requirement')
  const [purpose, setPurpose] = useState(() => emptyPurpose(lang))
  const [format, setFormat] = useState('docx')
  const content = importFile ? 'text' : authoringPurpose
  const chooseContent = !legacyType && !importFile
  const freeDocument = !legacyType && content === 'text'
  const spreadsheet = freeDocument && (importFile ? importFormat : format) === 'xlsx'
  const purposeKey = chooseContent && content !== 'text' ? purpose.key : ''
  const manualStart = chooseContent && !spreadsheet && !purposeKey
  const [pausedNumber, setPausedNumber] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const linkKind = linkTo?.kind || ''
  const reverseLink = !!linkTo?.reverse
  const draftKey = JSON.stringify([projectId, linkKind, reverseLink])
  const activeDraft = useRef(null)
  const outline = useOutlineStart({
    open: open && chooseContent && !spreadsheet,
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
    const title = importFile?.name.replace(/\.(?:docx|xlsx)$/i, '').trim() || ''
    setName(title)
    setShortCode(suggestShortCode(title))
    setCodeTouched(false)
    setFormat('docx')
    setAuthoringPurpose(linkKind === 'verifies' && !reverseLink ? 'test' : 'requirement')
    setPurpose(emptyPurpose(lang))
    setClearanceLevel(policy.defaultLevel)
    setError('')
    setBusy(false)
  }, [open, draftKey, linkKind, reverseLink, policy.defaultLevel, lang, importFile])

  const onName = (value) => {
    setName(value)
    if (!codeTouched) setShortCode(suggestShortCode(value))
  }

  const trimmedName = name.trim()
  const code = shortCode.trim()
  const codeValid = SHORT_CODE_RE.test(code)
  const target = linkTo?.documentId
    ? (documents || []).find((d) => d.id === linkTo.documentId) || null
    : null
  const preview = legacyType
    ? previewCode(legacyType, null, documents)
    : codeValid
      ? previewCode({ shortCode: code }, null, documents)
      : ''
  const newDocLabel = docName({
    code: preview,
    title: trimmedName || legacyType?.name || t('dmap.newDoc'),
  })
  const numbering = useCmsNumber({
    open: open && levelAllowed,
    projectId,
    level: clearanceLevel,
    shortCode: legacyType?.shortCode || code,
  })
  // Sınıf geçersizken CMS durur ve elle girilen numara sıfırlanır. Aynı taslakta
  // yalnız numarayı geri yükle. Tahsis yeni sınıfla tekrar doğrulanmalıdır.
  useEffect(() => {
    if (!open || (pausedNumber && pausedNumber.draftKey !== draftKey)) {
      if (pausedNumber) setPausedNumber(null)
    } else if (!levelAllowed) {
      if (numbering.number && !pausedNumber) {
        setPausedNumber({ draftKey, value: numbering.number })
      }
    } else if (pausedNumber && numbering.status !== 'loading' && !numbering.failed) {
      if (numbering.number !== pausedNumber.value) numbering.change(pausedNumber.value)
      setPausedNumber(null)
    }
  }, [open, draftKey, levelAllowed, numbering, pausedNumber])
  // The form scrolls independently of the footer. Keep the first missing field in view.
  let issue = null
  if (!legacyType) {
    if (!trimmedName) issue = { field: titleInput, message: t('creation.enterName') }
    else if (trimmedName.length > 120)
      issue = { field: titleInput, message: t('creation.shortenName') }
    else if (!codeValid)
      issue = {
        field: codeInput,
        message: t(code ? 'creation.correctCode' : 'creation.enterCode'),
      }
    else if (purposeKey === 'tdk38' && !hasReportPeriod(purpose.period))
      issue = {
        field: purpose.period.periodStart ? periodEndInput : periodStartInput,
        message: periodMessage(lang, purpose.period),
      }
  }
  const canSubmit =
    !issue && levelAllowed && !pausedNumber && numbering.canSave && (!manualStart || outline.valid)

  const submit = async (e) => {
    e?.preventDefault()
    if (!canSubmit || busy) return
    setBusy(true)
    setError('')
    try {
      // Sunucu custom.content değerini DocumentType.authoringPurpose olarak kaydeder.
      const body = legacyType
        ? { typeKey: legacyType.key, title: trimmedName || legacyType.name }
        : { custom: { name: trimmedName, shortCode: code, content } }
      if (spreadsheet) body.officeFormat = 'xlsx'
      if (purposeKey) {
        body.purposeKey = purposeKey
        body.purposeLanguage = purpose.language
        if (purposeKey === 'tdk38') body.purposePeriod = purpose.period
      }
      if (wantedParentId && (documents || []).some((d) => d.id === wantedParentId))
        body.parentDocumentId = wantedParentId
      Object.assign(body, numbering.body)
      body.clearanceLevel = clearanceLevel
      if (linkTo?.documentId && linkTo?.kind)
        body.linkTo = {
          documentId: linkTo.documentId,
          kind: linkTo.kind,
          ...(linkTo.kind === 'other' ? { customName: linkTo.customName } : {}),
          ...(reverseLink ? { reverse: true } : {}),
        }
      const doc = importFile
        ? await createFreeOfficeDocument(projectId, body, importFile)
        : manualStart && outline.mode !== 'blank'
          ? await outline.save(body)
          : await createSpecDocument(projectId, body)
      if (purposeKey && doc?.purposeKey !== purposeKey) {
        // The server may predate purpose support. The document already exists,
        // so finish this dialog and never invite a repeat submission.
        emitNotice('toast.raw', 'warning', {
          text:
            lang === 'en'
              ? 'The document was created, but the server did not confirm its headings and template. Check the server version before creating another copy.'
              : 'Doküman oluşturuldu ancak sunucu başlıkları ve şablonu doğrulamadı. Tekrar oluşturmadan önce sunucu sürümünü kontrol edin.',
        })
      }
      onCreated?.(doc, { position, linkTo })
    } catch (err) {
      if (importFile && err?.code === 'EXTRACT_LIMIT') {
        setError(labels.limit)
      } else if (
        importFile &&
        ['EURO_INVALID_XLSX', 'EURO_INVALID_DOCX', 'INVALID_FILE_TYPE'].includes(err?.code)
      ) {
        setError(labels.invalid.replace('{ext}', '.' + importFormat))
      } else {
        setError(outlineError(err, t) || numbering.error(err) || specErrorText(err, t))
      }
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={importFile ? labels.title : lang === 'tr' ? 'Yeni Doküman' : t('creation.document')}
      maxWidth="max-w-xl"
      persistent
      footer={
        <>
          {issue && (
            <div className="mr-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span id={`${formId}-reason`} role="status" className="text-ui-text-2">
                {issue.message}
              </span>
              <button
                type="button"
                className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline underline-offset-2"
                onClick={() => issue.field.current?.focus()}
              >
                {t('creation.goToField')}
              </button>
            </div>
          )}
          <Button
            variant="primary"
            type="submit"
            form={formId}
            loading={busy}
            disabled={!canSubmit}
            aria-describedby={issue ? `${formId}-reason` : undefined}
            data-testid="new-doc-submit"
          >
            {importFile ? labels.submit : t('proj.create')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-3" data-testid="new-doc-form">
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
            <p className="text-xs leading-relaxed text-ui-text-2">{labels.hint}</p>
          </div>
        )}
        <Field
          label={
            <>
              {t('creation.documentName')}
              {!legacyType && <span aria-hidden="true"> *</span>}
            </>
          }
        >
          <Input
            ref={titleInput}
            value={name}
            disabled={busy}
            required={!legacyType}
            onChange={(e) => onName(e.target.value)}
            maxLength={120}
            placeholder={legacyType?.name || t('spec.new.namePh')}
            data-testid="new-doc-title"
          />
        </Field>
        {legacyType && (
          <p className="text-xs text-ui-text-3" data-testid="new-doc-legacy-type">
            {t('creation.legacy', { type: `${legacyType.name} (${legacyType.shortCode})` })}
          </p>
        )}
        <div className={legacyType ? '' : 'grid gap-3 min-[440px]:grid-cols-2'}>
          {!legacyType && (
            <CreationField label={t('spec.new.shortCode')} help={t('creation.codeHelp')} required>
              <Input
                ref={codeInput}
                value={shortCode}
                onChange={(e) => {
                  setCodeTouched(true)
                  setShortCode(e.target.value.toLocaleUpperCase('tr-TR'))
                }}
                maxLength={20}
                required
                disabled={busy}
                aria-invalid={Boolean(code && !codeValid)}
                aria-describedby={code && !codeValid ? `${formId}-code-error` : undefined}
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
              <UploadClearanceSelect
                levels={levels}
                value={clearanceLevel}
                onChange={setClearanceLevel}
                disabled={busy || !levels.length}
                testId="new-doc-clearance"
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
              />
            )}
          </CreationField>
        </div>
        {!levelAllowed && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-ui-err">
            {t(levels.length ? 'creation.reselect' : 'creation.unavailable')}
            {levels.length === 1 && (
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
            )}
          </div>
        )}
        {!legacyType && code && !codeValid && (
          <p id={`${formId}-code-error`} role="alert" className="text-xs text-ui-err">
            {t('spec.new.shortCode.invalid')}
          </p>
        )}
        {preview && (
          <p
            className="text-xs text-ui-text-2"
            aria-live="polite"
            data-testid="new-doc-code-preview"
          >
            {t('spec.new.codePreview')}:{' '}
            <code className="font-semibold text-ui-text [overflow-wrap:anywhere]">{preview}</code>
          </p>
        )}
        {chooseContent && (
          <fieldset disabled={busy} className="min-w-0">
            <legend className="mb-1.5 text-xs font-semibold text-ui-text-2">
              {lang === 'tr' ? 'Doküman Türü' : t('creation.type')}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {CONTENT_KINDS.map((kind) => {
                const Icon = contentIcons[kind]
                const selected = authoringPurpose === kind
                const key = `spec.new.content.${kind}`
                return (
                  <label key={kind} className={choiceClass(selected)}>
                    <Icon size={16} />
                    <span className="text-[13px] font-semibold [overflow-wrap:anywhere]">
                      {kind === 'text' ? labels.name : t(key)}
                    </span>
                    <input
                      type="radio"
                      name="content"
                      value={kind}
                      checked={selected}
                      onChange={() => {
                        setAuthoringPurpose(kind)
                        setFormat('docx')
                        setError('')
                        setPurpose({ ...purpose, key: '' })
                      }}
                      data-testid={`new-doc-content-${kind}`}
                    />
                    <span className="col-span-full text-xs leading-snug text-ui-text-2">
                      {kind === 'text' ? labels.help : t(`${key}.help`)}
                    </span>
                  </label>
                )
              })}
            </div>
            {content !== 'text' && (
              <p className="mt-2 text-xs leading-relaxed text-ui-text-2">
                {t('spec.new.content.common')}
              </p>
            )}
          </fieldset>
        )}
        {chooseContent && content === 'text' && (
          <FormatChoice
            labels={labels}
            value={format}
            onChange={(next) => {
              setFormat(next)
              setError('')
            }}
            disabled={busy}
          />
        )}
        {chooseContent && content !== 'text' && (
          <NewDocumentPurpose
            content={authoringPurpose}
            value={purpose}
            onChange={setPurpose}
            startRef={periodStartInput}
            endRef={periodEndInput}
            disabled={busy}
          />
        )}
        {manualStart && <OutlineStart model={outline} documents={documents} disabled={busy} />}
        {levelAllowed && <CmsDocumentNumber model={numbering} disabled={busy} />}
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
