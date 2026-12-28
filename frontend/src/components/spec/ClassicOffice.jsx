import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { takeNewTextEditor } from './newTextEditor.js'
import { Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import Modal from '../common/Modal.jsx'
import { IconAlert, IconDownload } from '../common/Icons.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { downloadFile } from '../../services/apiClient.js'
import { buildProfileExportPath } from '../../services/templateService.js'
import { saveBlob } from '../../utils/download.js'
import { downloadBlockReason, downloadBlockText } from '../../utils/documentOwnership.js'
import { documentFileName, nativeDocumentFormat } from '../../utils/documentView.js'
import { emitNotice } from '../../utils/notify.js'
import { printPdf } from '../../utils/printPdf.js'
import { isPrintKey } from './officePalette.js'
import { hasTranslation, translate } from '../../i18n/translate.js'
import OfficeHistoryDialog from './history/OfficeHistoryButton.jsx'

const Workspace = lazy(() => import('./EuroOfficeWorkspace.jsx'))

const PrintIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M7 9V3h10v6M7 18H4v-9h16v9h-3M7 14h10v7H7z" />
  </svg>
)

const pdfErrors = {
  EURO_OFFICE_DISABLED: 'cover.pdfOff',
  MARKING_FAILED: 'cover.pdfUnmarked',
  EXPORT_SOURCE_CHANGED: 'cover.pdfChanged',
  PDF_BUSY: 'cover.pdfBusy',
  DOCUMENT_EXPORT_DENIED: 'cover.pdfDenied',
  PERMISSION_DENIED: 'cover.pdfDenied',
}

export default function ClassicOffice({
  projectId,
  doc,
  lang,
  canEdit: editAllowed,
  isOwner: owner,
  blocked,
  // The review state is still on its way. The cover waits instead of showing a disabled button.
  waiting = false,
  autoOpen = false,
  editRequested = false,
  onEditRequestTaken,
  toolbar,
  onEditing,
  onHistory,
  onProperties,
  onSaved,
  // The comments button is not on the page yet, because the review has not started.
  commentsLater = false,
  // Opens the window that reports an error to the owner. Absent when it cannot be reported.
  onReportError,
  // `{ save(), release(), changed }` for the page around the editor. `onChanged(bool)` reports
  // unsaved changes. See the contract in EuroOfficeWorkspace.
  sessionRef,
  onChanged,
}) {
  const isText = doc?.type?.authoringPurpose === 'text'
  const native = nativeDocumentFormat(doc)
  const spreadsheet = native === 'xlsx'
  const format = native || 'docx'
  const bytes = spreadsheet ? doc.officeBytes : doc?.wordBytes
  // Legacy text callers supplied a single edit flag. Workbooks require the
  // document-level owner check from the workspace, even for project managers.
  const isOwner = (owner ?? (!spreadsheet && editAllowed)) && !doc?.commentOnly
  const canEdit = isOwner && editAllowed && doc?.rights?.canEditContent !== false
  const [mode, setMode] = useState(null)
  const [history, setHistory] = useState(false)
  const attempted = useRef(false)
  const workspace = useRef(null)
  useImperativeHandle(
    sessionRef,
    () => ({
      save: () => workspace.current?.save() ?? Promise.resolve({ ok: true }),
      // A released session cannot be edited again. The document stays on screen for reading.
      release: async () => {
        const ok = (await workspace.current?.release()) ?? true
        if (ok) setMode((current) => (current === 'open' ? 'preview' : current))
        return ok
      },
      get changed() {
        return workspace.current?.changed ?? false
      },
    }),
    [],
  )
  useEffect(() => {
    if (!isText || blocked || attempted.current) return
    const created = takeNewTextEditor(projectId, doc.id)
    if (!autoOpen && !created) return
    if (!doc.officeAvailable) return
    // One entry per mounted document. Saving, restoring or refreshing permissions
    // must not restart the session. Existing structured text needs explicit consent.
    attempted.current = true
    const legacy = !created && !native && doc.nodeCount !== 0
    setMode(canEdit && !legacy ? 'open' : 'preview')
  }, [
    projectId,
    doc?.id,
    native,
    doc?.nodeCount,
    doc?.officeAvailable,
    isText,
    canEdit,
    blocked,
    autoOpen,
  ])
  // Yeni sürüm açıldı: düzenleme hakkı doküman yenilenince gelir. O zaman "Dokümanı düzenle" ile
  // aynı kipe geçilir, eski metnin ilk dönüşümü yine onay ister.
  useEffect(() => {
    if (!editRequested || !isText || !canEdit || blocked) return
    onEditRequestTaken?.()
    if (!doc.officeAvailable || mode === 'open') return
    attempted.current = true
    setMode(native || doc.nodeCount === 0 ? 'open' : 'consent')
  }, [
    editRequested,
    onEditRequestTaken,
    isText,
    canEdit,
    blocked,
    doc?.officeAvailable,
    native,
    doc?.nodeCount,
    mode,
  ])
  useEffect(() => {
    if (mode !== 'open' || !canEdit) return
    onEditing?.(true)
    return () => onEditing?.(false)
  }, [mode, canEdit, onEditing])
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [changed, setChanged] = useState(false)
  const auth = useAuth()
  const { paused } = useDocumentWindow()
  const language = lang === 'en' ? 'en' : 'tr'
  const say = (key) => {
    const sheet = 'spec.office.sheet.' + key
    return translate(
      spreadsheet && hasTranslation(sheet) ? sheet : 'spec.office.' + key,
      undefined,
      language,
    )
  }
  const hidden = !isText || (!native && !autoOpen && (!canEdit || !doc.officeAvailable))
  const editing = mode === 'open' || mode === 'preview'
  // The server makes the PDF from the saved file, for everyone who can open the document.
  const pdfReason = !doc?.officeAvailable
    ? 'cover.pdfOff'
    : !native && !doc.nodeCount
      ? 'cover.pdfEmpty'
      : null
  async function run(work) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const fetchFile = (kind, options) =>
    downloadFile(
      buildProfileExportPath(projectId, { documentId: doc.id, format: kind, ...options }),
      { fallbackName: documentFileName(doc, kind) },
    )
  const download = () =>
    run(async () => {
      if (!isOwner) return
      if (changed) emitNotice('spec.office.cover.fileSaved', 'info')
      const file = await fetchFile(format).catch(() => {
        throw new Error('cover.downloadError')
      })
      saveBlob(file.blob, file.filename)
    })
  const fetchPdf = (options) =>
    fetchFile('pdf', { ...options, overrides: { lang: language } }).catch((err) => {
      throw new Error(pdfErrors[err?.code] || 'cover.pdfError')
    })
  const downloadPdf = () =>
    run(async () => {
      if (changed) emitNotice('spec.office.cover.fileSaved', 'info')
      const file = await fetchPdf()
      saveBlob(file.blob, file.filename)
    })
  const print = () => {
    if (pdfReason) return emitNotice('spec.office.' + pdfReason, 'info')
    return run(async () => {
      if (changed) emitNotice('spec.office.cover.printSaved', 'info')
      const file = await fetchPdf({ print: true })
      await printPdf(file.blob, doc.title).catch(() => {
        throw new Error('cover.printError')
      })
    })
  }
  const printRef = useRef(null)
  useEffect(() => {
    printRef.current = print
  })
  // Printing the page itself would miss the document and its marking.
  const printable = !hidden && !paused && Boolean(native || editing)
  useEffect(() => {
    if (!printable) return
    const key = (event) => {
      if (!isPrintKey(event)) return
      event.preventDefault()
      if (!event.repeat) void printRef.current()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [printable])
  if (hidden) return null
  const start = () =>
    setMode(!canEdit ? 'preview' : native || doc.nodeCount === 0 ? 'open' : 'consent')
  const savedOnly = changed ? say('cover.fileSaved') : undefined
  const saved = isOwner && {
    key: 'download',
    label: say('cover.file'),
    description: savedOnly,
    disabled: busy,
    onSelect: download,
  }
  const pdf = {
    description: savedOnly,
    disabled: busy || Boolean(pdfReason),
    reason: pdfReason ? say(pdfReason) : undefined,
  }
  // The same menu on the cover and in the open editor.
  const fileActions = [
    (native || !editing) && saved,
    {
      ...pdf,
      key: 'pdf',
      icon: <IconDownload size={16} />,
      label: say('cover.pdf'),
      onSelect: downloadPdf,
    },
    {
      ...pdf,
      key: 'print',
      icon: <PrintIcon />,
      label: say('cover.print'),
      description: changed ? say('cover.printSaved') : undefined,
      onSelect: print,
    },
    commentsLater && {
      key: 'comments',
      label: say('cover.comments'),
      disabled: true,
      reason: say('cover.commentsLater'),
    },
    isOwner &&
      onHistory && {
        key: 'history',
        label: say('cover.history'),
        // Leaving for the history page would close an open editor.
        onSelect: editing ? () => setHistory(true) : onHistory,
        disabled: !editing && !!blocked,
        testId: 'office-history',
      },
    isOwner &&
      onProperties && {
        key: 'properties',
        label: say('cover.properties'),
        onSelect: onProperties,
        disabled: mode === 'open',
        reason: say('cover.propertiesBusy'),
      },
    onReportError && {
      key: 'report',
      icon: <IconAlert size={16} />,
      label: say('cover.report'),
      onSelect: onReportError,
    },
    // All of them stay in the first list of the menu.
  ]
    .filter(Boolean)
    .map((item) => ({ ...item, primary: true }))
  if (editing)
    return (
      <Suspense fallback={<span role="status">{say('cover.loading')}</span>}>
        <Workspace
          key={mode}
          {...{ projectId, doc, lang, toolbar, isOwner, fileActions }}
          onPrint={print}
          onChanged={(value) => {
            setChanged(value)
            onChanged?.(value)
          }}
          sessionRef={workspace}
          canEdit={mode === 'open' && canEdit}
          onRequestEdit={mode === 'preview' && canEdit && !blocked ? start : undefined}
          onSaved={onSaved}
          onClose={(changed) => {
            setMode(null)
            setHistory(false)
            if (changed) emitNotice('spec.office.saved', 'success')
          }}
        />
        <OfficeHistoryDialog
          {...{ projectId, doc }}
          open={history}
          onClose={() => setHistory(false)}
        />
        {error && <p role="alert">{say(error)}</p>}
      </Suspense>
    )
  // One main button. Everything else waits in the menu.
  const main = doc.officeAvailable
    ? { label: say(canEdit ? 'edit' : 'view'), disabled: !!blocked, onSelect: start }
    : saved
  const note = doc.officeAvailable
    ? canEdit
      ? 'own'
      : isOwner
        ? 'locked'
        : 'ready'
    : isOwner
      ? 'unavailable'
      : 'viewerOffline'
  // Only the owner gets the original file. Others read whom to ask and that the PDF is open to them.
  const block = !isOwner && native && downloadBlockReason(doc, projectId, auth, format)
  const why =
    block &&
    downloadBlockText((key, params) => translate(key, params, language), {
      ...block,
      pdf: block.pdf && !pdfReason,
    })
  return (
    <>
      {native || autoOpen ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <section
            {...actionTarget}
            className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 text-center"
          >
            <svg
              width="80"
              height="90"
              viewBox="0 0 80 90"
              fill="none"
              aria-hidden="true"
              className="text-ui-accent"
            >
              <path
                d="M15 4H48L68 24V76Q68 84 60 84H15Q7 84 7 76V12Q7 4 15 4Z"
                fill="currentColor"
                opacity=".12"
              />
              <path
                d={
                  'M15 4H48L68 24V76Q68 84 60 84H15Q7 84 7 76V12Q7 4 15 4ZM48 5V24H67' +
                  (spreadsheet
                    ? 'M19 35H56V68H19ZM19 46H56M19 57H56M32 35V68'
                    : 'M20 39H55M20 51H55M20 63H43')
                }
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <div>
              <p className="text-xs font-semibold text-ui-text-3">
                {native ? format.toUpperCase() : doc.code}
                {native && Number.isFinite(bytes) && ` · ${Math.ceil(bytes / 1024)} KB`}
              </p>
              <h2 data-preserve-case="" className="break-words text-xl font-semibold text-ui-text">
                {doc.title}
              </h2>
            </div>
            <p className="max-w-md text-sm text-ui-text-2">{say('cover.' + note)}</p>
            {why && <p className="max-w-md text-sm text-ui-text-2">{why}</p>}
            <div className="flex items-center justify-center gap-2">
              {waiting && main?.disabled ? (
                <p role="status" className="text-sm text-ui-text-2">
                  {say('cover.loading')}
                </p>
              ) : (
                main && (
                  <Button variant="primary" disabled={main.disabled} onClick={main.onSelect}>
                    {main.label}
                  </Button>
                )
              )}
              <ContextActions
                label={doc.title || doc.code || say('editor')}
                items={fileActions.filter((item) => main !== saved || item.key !== 'download')}
              />
            </div>
            {error && <p role="alert">{say(error)}</p>}
          </section>
        </div>
      ) : (
        <Button size="sm" disabled={blocked} onClick={start} data-testid="classic-office-open">
          {say('cover.open')}
        </Button>
      )}
      {mode === 'consent' && canEdit && (
        <Modal
          open
          title={say('editor')}
          onClose={() => setMode(null)}
          footer={
            <>
              <Button
                variant="primary"
                disabled={!canEdit || blocked}
                onClick={() => setMode('open')}
              >
                {say('cover.convert')}
              </Button>
              <Button onClick={() => setMode(null)}>{say('cancel')}</Button>
            </>
          }
        >
          <p className="text-sm">{say('cover.convertNow')}</p>
          <p className="mt-3 text-sm text-ui-text-2">{say('cover.convertNext')}</p>
        </Modal>
      )}
    </>
  )
}
