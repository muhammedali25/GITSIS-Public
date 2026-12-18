// ============================================================================
//  DocumentExportMenu.jsx — Belge Görünümü "Dışa aktar" menüsü.
//  GET /projects/:pid/export/document?format=docx|html&types=&rootId=&include=
//    docx -> kayıp raporu incelenir, dosya adı Content-Disposition'dan alınır
//    html -> yazdırılabilir HTML yeni sekmede açılır
//  413 = belge çok büyük (kapsamı daraltma önerilir).
// ============================================================================
import { useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from '../common/Modal.jsx'
import { reviewWord } from '../templates/wordReview.jsx'
import {
  ExportFormats,
  ExportSummary,
  PlainOptions,
  useExportAccess,
} from '../templates/ExportChoices.jsx'
import { typeLabel } from '../../utils/valueLabels.js'
import { downloadFile } from '../../services/apiClient.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { exportDocument } from '../../services/dataService.js'
import { wordLosses } from '../../services/templateService.js'
import { saveBlob } from '../../utils/download.js'
import {
  buildDocumentExportPath,
  exportErrorKey,
  withNoScriptCsp,
} from '../../utils/documentView.js'

function showPreparation(doc, title, message, lang) {
  if (!doc?.body) return
  doc.title = title
  doc.documentElement.lang = lang
  const heading = doc.createElement('h1')
  heading.textContent = title
  const status = doc.createElement('p')
  status.setAttribute('role', 'status')
  status.textContent = message
  doc.body.replaceChildren(heading, status)
}

export default function DocumentExportMenu({
  projectId,
  types = [],
  rootId = null,
  scopeLabel,
  documentName,
}) {
  const { t, lang } = useLang()
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState('docx')
  const [include, setInclude] = useState(['tests'])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null) // { kind: 'error' | 'info', text }

  const [language, setLanguage] = useState(lang)
  const [whole, setWhole] = useState(false)
  const { denied, testsDenied } = useExportAccess()
  const filtered = Boolean(types.length || rootId)
  const scope = [rootId && (scopeLabel || rootId), types.map((key) => typeLabel(key, t)).join(', ')]
    .filter(Boolean)
    .join(' · ')
  const close = () => {
    if (busy) return
    setWhole(false)
    setMessage(null)
    setOpen(false)
  }

  const run = async () => {
    if (busy || denied || !projectId) return
    setMessage(null)
    setBusy(true)
    // Yeni sekme, kullanici tiklamasi sirasinda (await'ten ONCE) acilmali;
    // aksi halde acilir-pencere engelleyicileri durdurur.
    let win
    try {
      if (format === 'html') {
        win = window.open('', '_blank')
        if (win) {
          win.opener = null
          showPreparation(
            win.document,
            whole ? t('docView.wholeProject') : documentName || scopeLabel || t('docView.export'),
            t('docView.export.busy'),
            lang,
          )
        }
      }
      const opts = {
        format,
        types: whole ? [] : types,
        rootId: whole ? null : rootId,
        include: include.filter((k) => k !== 'tests' || !testsDenied),
      }
      // Ortak yol kurucu boş diziyi atlıyor. Sunucuda parametre yoksa
      // testler ve bağlar eklenir. Açık boş seçim için include= zorunlu.
      const { blob, filename, headers } =
        opts.include.length && language === 'tr'
          ? await exportDocument(projectId, opts)
          : await downloadFile(
              buildDocumentExportPath(projectId, opts) +
                (opts.include.length ? '' : '&include=') +
                (language === 'en' ? '&lang=en' : ''),
              { fallbackName: `Doküman.${format}` },
            )
      if (format === 'html') {
        const html = withNoScriptCsp(await blob.text())
        const preview = new Blob([html], { type: 'text/html;charset=utf-8' })
        if (win && !win.closed) {
          const url = URL.createObjectURL(preview)
          setTimeout(() => URL.revokeObjectURL(url), 120000)
          win.location.href = url
        } else {
          saveBlob(preview, filename)
          setMessage({
            kind: 'info',
            text: t(win ? 'ux262.f.closed' : 'docView.export.popupBlocked'),
          })
          return
        }
      } else {
        if (!(await reviewWord({ blob, filename, losses: wordLosses(headers) }, t))) return
        saveBlob(blob, filename)
      }
      setWhole(false)
      setOpen(false)
    } catch (err) {
      win?.close()
      setMessage({ kind: 'error', text: t(exportErrorKey(err)) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        className="btn-secondary"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="doc-export-toggle"
        onClick={() => setOpen(true)}
      >
        {t('docView.export')}
      </button>
      {open &&
        createPortal(
          <Modal
            open
            persistent
            title={t('docView.export')}
            onClose={close}
            maxWidth="max-w-xl"
            footer={
              <>
                <button
                  type="button"
                  className="btn-primary disabled:opacity-60"
                  disabled={busy || denied || !projectId}
                  onClick={run}
                  data-testid="doc-export-run"
                >
                  {busy ? t('docView.export.busy') : t('docView.export.run')}
                </button>
                <button type="button" className="btn-secondary" disabled={busy} onClick={close}>
                  {t('chain.cmp.cancel')}
                </button>
              </>
            }
          >
            <fieldset
              disabled={busy || denied}
              aria-busy={busy}
              className="min-w-0 space-y-4"
              data-testid="doc-export-menu"
            >
              <ExportSummary
                scope={whole || !filtered ? t('docView.wholeProject') : scope}
                denied={denied}
                testsDenied={testsDenied}
              >
                <p>{t('exportUx.tree')}</p>
                {include.includes('history') && <p>{t('exportUx.history')}</p>}
                {whole && <p className="font-semibold text-ui-warn">{t('exportUx.expanded')}</p>}
              </ExportSummary>
              {filtered && (
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={whole}
                    onChange={(e) => setWhole(e.target.checked)}
                    data-testid="doc-export-whole"
                  />
                  {t('exportUx.whole')}
                </label>
              )}
              <ExportFormats prefix="doc-export" format={format} setFormat={setFormat} />
              <PlainOptions
                prefix="doc-export"
                include={include}
                setInclude={setInclude}
                language={language}
                setLanguage={setLanguage}
                testsDenied={testsDenied}
              />
              {message && (
                <p
                  role={message.kind === 'error' ? 'alert' : 'status'}
                  data-testid="doc-export-message"
                  className="rounded-lg bg-ui-warn-bg px-3 py-2 text-xs font-medium text-ui-warn"
                >
                  {message.text}
                </p>
              )}
            </fieldset>
          </Modal>,
          document.body,
        )}
    </div>
  )
}
