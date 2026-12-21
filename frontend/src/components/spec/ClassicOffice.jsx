import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { takeNewTextEditor } from './newTextEditor.js'
import { Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import Modal from '../common/Modal.jsx'
import { downloadBlob } from '../../services/apiClient.js'
import { saveBlob } from '../../utils/download.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'

const Workspace = lazy(() => import('./EuroOfficeWorkspace.jsx'))
const strings = {
  tr: {
    title: 'Klasik Metin Editörü',
    open: 'Metin Editöründe Aç',
    edit: 'Dokümanı Düzenle',
    view: 'Dokümanı İncele',
    confirm: 'Düzenlemeye Başla',
    cancel: 'İptal',
    old: 'İlk kayıtta bu dokümanın asıl dosyası DOCX olacak. Mevcut başlık ve metinler bu dosyaya aktarılır. Kaydetmeden önce özellikle tabloları, görselleri ve sayfa düzenini kontrol edin.',
    next: 'İlk kayıttan sonra eski metin alanı kilitlenir. Düzenlemeleri klasik metin editöründe yapabilirsiniz. Yorumlar ve onay GİTSİS’te kalır. Kaydedilen DOCX sürümlerini indirebilirsiniz. Paragraf bazında karşılaştırma ve geri alma desteklenmez.',
    ready: 'Bu dokümanı yalnızca sahibi düzenleyebilir.',
    viewerOffline: 'Metin görüntüleyici şu anda kapalı.',
    offline: 'Doküman oluşturuldu. Klasik metin editörü bu kurulumda kapalı.',
    unavailable: 'Metin editörü şu anda kapalı. Kayıtlı DOCX dosyasını indirebilirsiniz.',
    file: 'DOCX İndir',
    saved: 'Kayıtlı DOCX Dosyasını İndir',
    sheet: {
      title: 'Hesap Tablosu Editörü',
      open: 'Hesap Tablosunu Aç',
      edit: 'Hesap Tablosunu Düzenle',
      view: 'Hesap Tablosunu İncele',
      ready: 'Hesap tablosunu yalnızca doküman sahibi düzenleyebilir.',
      viewerOffline: 'Hesap tablosu görüntüleyicisi şu anda kapalı.',
      unavailable: 'Hesap tablosu editörü şu anda kapalı. Kayıtlı XLSX dosyasını indirebilirsiniz.',
      file: 'XLSX İndir',
      saved: 'Kayıtlı XLSX Dosyasını İndir',
      error: 'XLSX indirilemedi. Yetkinizi ve bağlantınızı kontrol edin.',
    },
    history: 'Geçmiş',
    properties: 'Özellikler',
    busy: 'Düzenleyici yükleniyor…',
    error: 'DOCX indirilemedi. Yetkinizi ve bağlantınızı kontrol edin.',
  },
  en: {
    title: 'Classic Text Editor',
    offline: 'Document created. The classic text editor is disabled on this installation.',
    open: 'Open in Text Editor',
    edit: 'Edit Document',
    view: 'View Document',
    confirm: 'Start Editing',
    cancel: 'Cancel',
    old: 'The first save will make DOCX the source for this document. Existing headings and text will be copied into the file. Check the tables, images and page layout before saving.',
    next: 'The first save locks the previous text area. Use the classic text editor for further changes. Comments and approval stay in GİTSİS. You can download saved DOCX versions. You cannot compare or restore individual paragraphs.',
    ready: 'Only the document owner can edit this document.',
    viewerOffline: 'The document viewer is currently unavailable.',
    unavailable: 'The text editor is unavailable. You can still download the saved DOCX file.',
    file: 'Download DOCX',
    saved: 'Download Saved DOCX',
    sheet: {
      title: 'Spreadsheet Editor',
      open: 'Open Spreadsheet',
      edit: 'Edit Spreadsheet',
      view: 'View Spreadsheet',
      ready: 'Only the document owner can edit this spreadsheet.',
      viewerOffline: 'The spreadsheet viewer is currently unavailable.',
      unavailable: 'The spreadsheet editor is unavailable. You can download the saved XLSX file.',
      file: 'Download XLSX',
      saved: 'Download Saved XLSX',
      error: 'Could not download the XLSX. Check your connection and permissions.',
    },
    history: 'History',
    properties: 'Properties',
    busy: 'Loading the editor…',
    error: 'Could not download the DOCX. Check your connection and permissions.',
  },
}

export default function ClassicOffice({
  projectId,
  doc,
  lang,
  canEdit: editAllowed,
  isOwner: owner,
  blocked,
  autoOpen = false,
  toolbar,
  onEditing,
  onHistory,
  onProperties,
  onSaved,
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
  const attempted = useRef(false)
  useEffect(() => {
    if (!isText || blocked || attempted.current) return
    const created = takeNewTextEditor(projectId, doc.id)
    if (!autoOpen && !created) return
    if (!doc.officeAvailable) {
      if (created && !native) setMode('offline')
      return
    }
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
  useEffect(() => {
    if (mode !== 'open' || !canEdit) return
    onEditing?.(true)
    return () => onEditing?.(false)
  }, [mode, canEdit, onEditing])
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const base = strings[lang] || strings.tr
  const text = spreadsheet ? { ...base, ...base.sheet } : base
  if (isText && canEdit && mode === 'offline' && !doc.officeAvailable)
    return (
      <span role="status" className="text-xs text-ui-warn">
        {text.offline}
      </span>
    )
  if (!isText || (!native && !autoOpen && (!canEdit || !doc.officeAvailable))) return null
  async function download() {
    if (!isOwner || busy) return
    setBusy(true)
    setError(false)
    try {
      const id = encodeURIComponent(doc.id)
      const blob = await downloadBlob(
        `/projects/${encodeURIComponent(projectId)}/export/document?format=${format}&documentId=${id}`,
      )
      saveBlob(blob, (doc.code || 'GITSIS').replace(/[^A-Za-z0-9_-]/g, '_') + '.' + format)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const start = () =>
    setMode(!canEdit ? 'preview' : native || doc.nodeCount === 0 ? 'open' : 'consent')
  const fileActions = [
    isOwner &&
      native && {
        key: 'saved',
        label: text.saved,
        disabled: busy,
        onSelect: download,
      },
    isOwner &&
      onHistory &&
      !blocked &&
      mode !== 'open' && {
        key: 'history',
        label: lang === 'en' ? 'Open Version History' : 'Sürüm Geçmişini Aç',
        onSelect: onHistory,
      },
  ]
  const menu = (
    <ContextActions
      label={doc.title || doc.code || text.title}
      items={[
        doc.officeAvailable && {
          key: 'open',
          label: canEdit ? text.open : text.view,
          disabled: !!blocked,
          onSelect: start,
        },
        ...fileActions,
      ]}
    />
  )
  if (mode === 'open' || mode === 'preview')
    return (
      <Suspense fallback={<span role="status">{text.busy}</span>}>
        <Workspace
          key={mode}
          {...{ projectId, doc, lang, toolbar, isOwner, fileActions }}
          canEdit={mode === 'open' && canEdit}
          onRequestEdit={mode === 'preview' && canEdit && !blocked ? start : undefined}
          onClose={(changed) => {
            setMode(null)
            if (changed) onSaved?.()
          }}
        />
        {error && <p role="alert">{text.error}</p>}
      </Suspense>
    )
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
            <p className="max-w-md text-sm text-ui-text-2">
              {doc.officeAvailable ? text.ready : isOwner ? text.unavailable : text.viewerOffline}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {doc.officeAvailable && (
                <Button variant="primary" disabled={blocked} onClick={start}>
                  {canEdit ? text.edit : text.view}
                </Button>
              )}
              {isOwner && (
                <>
                  <Button disabled={busy} onClick={download}>
                    {text.file}
                  </Button>
                  {onHistory && <Button onClick={onHistory}>{text.history}</Button>}
                  {onProperties && <Button onClick={onProperties}>{text.properties}</Button>}
                </>
              )}
              {menu}
            </div>
            {error && <p role="alert">{text.error}</p>}
          </section>
        </div>
      ) : (
        <span {...actionTarget} className="inline-flex items-center gap-1">
          <Button size="sm" disabled={blocked} onClick={start} data-testid="classic-office-open">
            {text.open}
          </Button>
          {menu}
        </span>
      )}
      {mode === 'consent' && canEdit && (
        <Modal
          open
          title={text.title}
          onClose={() => setMode(null)}
          footer={
            <>
              <Button onClick={() => setMode(null)}>{text.cancel}</Button>
              <Button
                variant="primary"
                disabled={!canEdit || blocked}
                onClick={() => setMode('open')}
              >
                {text.confirm}
              </Button>
            </>
          }
        >
          <p className="text-sm">{text.old}</p>
          <p className="mt-3 text-sm text-ui-text-2">{text.next}</p>
        </Modal>
      )}
    </>
  )
}
