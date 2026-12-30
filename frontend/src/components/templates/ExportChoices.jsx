import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { downloadFile } from '../../services/apiClient.js'
import {
  buildProfileExportPath,
  getExportMarking,
  wordLosses,
} from '../../services/templateService.js'
import { clearanceDisplay, isValidClearanceLevel } from '../../utils/clearance.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { getModel } from '../../utils/dataModelStore.js'
import { EXPORT_FORMATS, EXPORT_INCLUDES } from '../../utils/documentView.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { exportErrorText } from './exportRun.js'

const extensionOf = (format) => (['html', 'xlsx', 'pdf'].includes(format) ? format : 'docx')

/** Çıktı yolu. `cover`, `toc` ve `content` templateService'te olmayan ek seçimlerdir. */
export function exportPath(projectId, opts, { cover = true, toc = true, content = false } = {}) {
  return (
    buildProfileExportPath(projectId, opts) +
    (cover ? '' : '&cover=0') +
    (toc ? '' : '&toc=0') +
    (content ? '&content=1' : '')
  )
}

/** Dosyayı alır, kaydetmez. `losses`: boş nesne eksik yok, null rapor yok demektir. */
export async function fetchExport(
  projectId,
  opts,
  { signal, name, onDownloadProgress, ...flags } = {},
) {
  const file = await downloadFile(exportPath(projectId, opts, flags), {
    fallbackName: name || `Doküman.${extensionOf(opts.format)}`,
    ...(signal && { signal }),
    ...(onDownloadProgress && { onDownloadProgress }),
  })
  return {
    ...file,
    templateSource: file.headers?.['x-template-source'] || null,
    losses: wordLosses(file.headers),
  }
}

const PDF_ERRORS = {
  EURO_OFFICE_DISABLED: 'spec.office.cover.pdfOff',
  MARKING_FAILED: 'spec.office.cover.pdfUnmarked',
  EXPORT_SOURCE_CHANGED: 'spec.office.cover.pdfChanged',
  QDMS_FILE_MISMATCH: 'exportUx.fileMismatch',
  DOCUMENT_EXPORT_DENIED: 'spec.office.cover.pdfDenied',
  PERMISSION_DENIED: 'spec.office.cover.pdfDenied',
  PDF_BUSY: 'exportUx.pdfBusy',
}

/** İndirme hatasının ekranda yazılan metni. PDF'in kendi nedenleri vardır. */
export function exportFailureText(err, t, format) {
  if (format !== 'pdf' || err?.status === 413) return exportErrorText(err, t)
  if (PDF_ERRORS[err?.code]) return t(PDF_ERRORS[err.code])
  return t(err?.status === 403 ? 'spec.office.cover.pdfDenied' : 'spec.office.cover.pdfError')
}

/** İşaretli PDF'i indirir. `off`: PDF hizmeti kapalı, ekran başka yol gösterir. */
export async function savePdf(projectId, opts, t, onDownloadProgress) {
  try {
    const file = await fetchExport(projectId, { ...opts, format: 'pdf' }, { onDownloadProgress })
    saveBlob(file.blob, file.filename)
    emitNotice('spec.export.pdfDone', 'success', { file: file.filename })
    if (file.losses && Object.keys(file.losses).length)
      emitNotice('out.dl.check', 'info', { list: file.filename })
    return { ok: true, off: false }
  } catch (err) {
    emitNotice('toast.raw', 'error', { text: exportFailureText(err, t, 'pdf') })
    return { ok: false, off: err?.code === 'EURO_OFFICE_DISABLED' }
  }
}

// Sunucudaki exportDocumentHandler en az bir okunabilir gereksinim tipi arar.
// Bağlam yoksa karar yine sunucuda. Bu denetim bir yetki vermez.
export function useExportAccess() {
  const { currentUser, can } = useSafeAuth()
  if (!currentUser) return { denied: false, testsDenied: false }
  const model = getModel()
  const readable = (kind, type) => can('read', componentKeyOf(kind, type))
  return {
    denied: !model.reqTypes({ active: false }).some((type) => readable('requirement', type)),
    testsDenied: !model.testTypes({ active: false }).some((type) => readable('test', type)),
  }
}

/**
 * Çıktıya basılacak dereceyi sunucudan, dosyayı üretecek yolla okur. Yol boşsa istek yapılmaz.
 * Yanıt gelmeden veya alınamazsa null döner. Eski yolun derecesi yeni seçimde gösterilmez.
 */
export function useExportMarking(path, revision = 0) {
  const key = `${revision} ${path}`
  const [state, setState] = useState(null)
  useEffect(() => {
    setState(null)
    if (!path) return undefined
    let off = false
    Promise.resolve()
      .then(() => getExportMarking(path))
      .then((result) => {
        if (!off && isValidClearanceLevel(result?.marking)) setState({ key, result })
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [path, key])
  return path && state?.key === key ? state.result : null
}

const CAUSES = [
  'baseline',
  'items',
  'images',
  'references',
  'links',
  'tests',
  'projectTests',
  'template',
  'methods',
  'content',
  'appendices',
]

function OutputMarking({ marking, documentLevel, cause }) {
  const { t } = useLang()
  return (
    <>
      <p className="font-semibold text-ui-text" data-testid="export-marking">
        {t('exportUx.markingLevel', { level: clearanceDisplay(marking, t) })}
      </p>
      {isValidClearanceLevel(documentLevel) &&
        marking > documentLevel &&
        CAUSES.includes(cause) && (
          <p data-testid="export-marking-cause">
            {t('exportUx.markingRaised', {
              document: clearanceDisplay(documentLevel, t),
              cause: t(`exportUx.markingCause.${cause}`),
            })}
          </p>
        )}
    </>
  )
}

export function ExportSummary({ scope, denied, testsDenied, marking, children }) {
  const { t } = useLang()
  return (
    <div
      className="space-y-1 break-words rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
      data-testid="export-summary"
    >
      <p className="font-semibold text-ui-text">{t('docView.export.scope', { scope })}</p>
      {children}
      {marking && <OutputMarking {...marking} />}
      <p>{t('exportUx.marking')}</p>
      {denied ? (
        <p className="font-semibold text-ui-err" role="alert">
          {t('exportUx.denied')}
        </p>
      ) : testsDenied ? (
        <p className="font-semibold text-ui-warn">{t('exportUx.testsDenied')}</p>
      ) : null}
    </div>
  )
}

/** `formats` verilmezse Word ve HTML. `labels`: biçim adının yerine yazılacak metin anahtarı. */
export function ExportFormats({
  prefix,
  format,
  setFormat,
  formats = EXPORT_FORMATS,
  labels = {},
}) {
  const { t } = useLang()
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-ui-text-2">
        {t('docView.export.format')}
      </legend>
      {formats.map((f) => (
        <label key={f} className="flex items-center gap-2 py-0.5 text-[13px]">
          <input
            type="radio"
            name={`${prefix}-format`}
            value={f}
            checked={format === f}
            onChange={() => setFormat(f)}
            data-testid={`${prefix}-format-${f}`}
          />
          {t(labels[f] || `docView.export.${f}`)}
        </label>
      ))}
      {format === 'html' && <p className="mt-1 text-xs text-ui-text-2">{t('exportUx.pdf')}</p>}
    </fieldset>
  )
}

export function PlainOptions({ prefix, include, setInclude, language, setLanguage, testsDenied }) {
  const { t } = useLang()
  const toggle = (key) =>
    setInclude((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
  return (
    <div className="grid gap-3 text-[13px] sm:grid-cols-2">
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">
          {t('docView.export.include')}
        </legend>
        {EXPORT_INCLUDES.map((k) => (
          <label key={k} className="flex items-center gap-2 py-0.5">
            <input
              type="checkbox"
              checked={include.includes(k) && !(k === 'tests' && testsDenied)}
              disabled={k === 'tests' && testsDenied}
              onChange={() => toggle(k)}
              data-testid={`${prefix}-include-${k}`}
            />
            {t(`docView.export.include.${k}`)}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.prof.lang')}</legend>
        {['tr', 'en'].map((l) => (
          <label key={l} className="flex items-center gap-2 py-0.5">
            <input
              type="radio"
              name={`${prefix}-language`}
              checked={language === l}
              onChange={() => setLanguage(l)}
            />
            {l === 'tr' ? 'Türkçe' : 'English'}
          </label>
        ))}
      </fieldset>
    </div>
  )
}
