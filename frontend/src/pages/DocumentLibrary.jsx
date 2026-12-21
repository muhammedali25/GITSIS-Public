// ============================================================================
//  DocumentLibrary.jsx  —  "Dökümanlar" sekmesi: proje belge kütüphanesi.
//  Kullanıcı bilgisayarından PDF / Excel (.xlsx, .xls) belge yükler; belge
//  backend'de (PostgreSQL) saklandığı için bir kez yüklendikten sonra listede
//  kalıcı olarak görünür. Yeni yüklemeler kütüphaneye eklenir; belgeler
//  indirilebilir ve (yetkiliyse) silinebilir.
//
//  Veri akışı: UI -> dataService (listDocuments/uploadDocument/...) ->
//  apiClient -> /api/projects/:pid/documents -> Prisma -> Postgres.
//  Liste sayfa bazlı tutulur (AppContext'e taşınmaz): belge listesi büyük
//  olabilir ve yalnızca bu sayfada gereklidir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { useProject } from '../context/ProjectContext.jsx'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { moveToBin } from '../utils/navigationMotion.js'
import { formatDateTime } from '../utils/format.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import Modal from '../components/common/Modal.jsx'
import { ClearanceBadge } from '../components/common/Badge.jsx'
import { clearanceChoices, clearanceDisplay } from '../utils/clearance.js'
import UploadClearanceSelect from '../components/common/UploadClearanceSelect.jsx'
import FileIntentDialog from '../components/common/FileIntentDialog.jsx'
import { libraryAccept, scanImage, spreadsheet } from '../services/fileIntentService.js'
import DocumentPreviewModal from '../components/common/DocumentPreviewModal.jsx'
import RequirementForm from '../components/requirements/RequirementForm.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { documentMenus } from '../i18n/documentMenus.js'
import { deriveTitle } from '../components/documents/DocumentTextView.jsx'
import useDataModel from '../hooks/useDataModel.js'
import {
  IconDoc,
  IconUpload,
  IconDownload,
  IconTrash,
  IconSearch,
  IconLoader,
  IconAlert,
  IconEye,
  IconSparkle,
  IconList,
} from '../components/common/Icons.jsx'
import {
  listDocuments,
  uploadDocument,
  downloadDocument,
  deleteDocument,
  updateDocumentClearance,
} from '../services/dataService.js'

// Backend ile AYNI liste (documents.js MIME_BY_EXT) — dosya secici filtresi.
const ACCEPT = libraryAccept
const ALLOWED_EXT = ACCEPT.split(',')
const MAX_SIZE = 20 * 1024 * 1024

const extOf = (name) => {
  const i = String(name || '').lastIndexOf('.')
  return i < 0 ? '' : name.slice(i).toLowerCase()
}

/** Bayt -> okunabilir boyut (1 ondalık). */
function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Sunucu hatasini (apiClient `toError`: .status/.code/.message) yerel, anlasilir
 * mesaja cevirir. Boyut (413) ve sure (408/504) sinirlari ayri anlatilir; sunucu
 * metni Turkce-ASCII oldugu icin bilinen durumlarda kullanilmaz.
 */
export function documentErrorMessage(e, t, fallbackKey, fileName) {
  const st = e?.status
  const name = fileName ? ` (${fileName})` : ''
  if (st === 413) return t('docs.errServerSize') + name
  if (st === 408 || st === 504) return t('docs.errServerTimeout') + name
  if (st === 415) return t('fileIntent.formatError') + name
  if (e?.code === 'ECONNABORTED' || /timeout/i.test(e?.message || '')) {
    return t('docs.errClientTimeout') + name
  }
  if (st === 0 || e?.message === 'Network Error') return t('docs.errNetwork')
  return e?.message || t(fallbackKey)
}

/** Metin cikarma durumu rozeti (listede): ready / pending / unsupported / failed. */
export function ExtractionBadge({ status, t }) {
  const key = ['ready', 'pending', 'unsupported', 'failed'].includes(status) ? status : 'pending'
  const cls = {
    ready: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
    pending: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    unsupported: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    failed: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  }[key]
  return (
    <span
      data-testid="extraction-badge"
      data-status={key}
      title={t(`docs.extract.${key}.hint`)}
      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold ${cls}`}
    >
      {key === 'failed' && <IconAlert size={12} />}
      {t(`docs.extract.${key}`)}
    </span>
  )
}

/** Uzantıya göre renkli tip rozeti. */
function TypeBadge({ ext }) {
  const isPdf = ext === '.pdf'
  const cls = isPdf
    ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
  return (
    <span className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase ${cls}`}>
      {(ext || '').replace('.', '') || '—'}
    </span>
  )
}

export default function DocumentLibrary({ onNavigate }) {
  const { activeProjectId } = useProject()
  const Library = useInRouterContext() ? LinkedLibrary : FileLibrary
  return <Library key={activeProjectId} activeProjectId={activeProjectId} onNavigate={onNavigate} />
}

function LinkedLibrary(props) {
  const [params, setParams] = useSearchParams()
  const clearFileLink = () => {
    const next = new URLSearchParams(params)
    next.delete('file')
    setParams(next, { replace: true })
  }
  return <FileLibrary {...props} fileId={params.get('file')} clearFileLink={clearFileLink} />
}

function FileLibrary({ activeProjectId, onNavigate, fileId, clearFileLink }) {
  const { model } = useDataModel()
  // Belge listesi kasten AppContext'e tasinmadi (bkz. yukaridaki not) ama
  // yukleme/silme AuditLog'a yazdigi icin Degisiklik Tarihcesi'nin bunu
  // gormesi icin AppContext'in genel refresh()'ini de tetiklemeliyiz.
  const { refresh, requirements } = useApp()
  const { isProjectLead, can, projectAccess } = useAuth()
  // Gizlilik sınıfını PY, proje teknik yürütücüsü ve yönetici değiştirir (sunucu CLASSIFIER_ROLES).
  const canClassify = Boolean(projectAccess?.canClassify) || isProjectLead
  const { t, lang } = useLang()
  const labels = documentMenus(lang)
  const fileRef = useRef(null)

  const [docs, setDocs] = useState([])
  const [fetching, setFetching] = useState(true)
  const [requestedFile, setRequestedFile] = useState(fileId)
  const loading = fetching || Boolean(fileId && fileId !== requestedFile)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [notice, setNotice] = useState(null)
  const [query, setQuery] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [busyId, setBusyId] = useState(null)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [localPreview, setLocalPreview] = useState(null)
  const [intentFile, setIntentFile] = useState(null)
  // Bağlantıdaki kimliği yalnızca etkin projenin erişilebilir dosyalarıyla eşleştir.
  const linkedFile =
    fileId && !loading && !loadFailed ? docs.find((doc) => doc.id === fileId) : null
  const previewTarget = fileId ? linkedFile : localPreview?.doc
  const openPreview = (doc, mode = null) => {
    if (fileId) clearFileLink()
    setLocalPreview({ doc, mode })
  }
  const closePreview = () => {
    if (fileId) clearFileLink()
    setLocalPreview(null)
  }
  // Metin secimiyle acilan ON-DOLU gereksinim formu.
  //   { source: {...}, initialValues: { title, description } }
  const [draft, setDraft] = useState(null)

  const canUpload = can('write')
  const canDelete = isProjectLead || can('delete')
  const [uploadLevel, setUploadLevel] = useState(1)
  // Seviye yukseltmesi alintiyi sizdiracaksa 409 -> onay modali.
  //   { doc, level, requirements: [{id, text_id}] }
  const [scrubTarget, setScrubTarget] = useState(null)
  // Gizlilik sınıfı değişikliği için zorunlu gerekçe: { doc, level }
  const [classifyTarget, setClassifyTarget] = useState(null)
  const [scrubBusy, setScrubBusy] = useState(false)

  const requestId = useRef(0)
  const reload = useCallback(async () => {
    if (!activeProjectId) return
    const id = ++requestId.current
    setFetching(true)
    try {
      const rows = await listDocuments(activeProjectId)
      if (id !== requestId.current) return
      if (!Array.isArray(rows)) throw new Error(t('docs.loadError'))
      setDocs(rows)
      setError(null)
      setLoadFailed(false)
    } catch (e) {
      if (id !== requestId.current) return
      setError(documentErrorMessage(e, t, 'docs.loadError'))
      setLoadFailed(true)
    } finally {
      if (id === requestId.current) setFetching(false)
    }
  }, [activeProjectId, t])

  useEffect(() => {
    reload()
  }, [reload])

  // Palet kütüphane açıkken de kullanılabilir. Yeni bağlantıyı eski listeyle açma.
  useEffect(() => {
    if (fileId === requestedFile) return
    setRequestedFile(fileId)
    if (!fileId) return
    setLocalPreview(null)
    reload()
  }, [fileId, requestedFile, reload])

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR')
    if (!q) return docs
    return docs.filter((d) =>
      [d.fileName, d.description, d.uploadedBy]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase('tr-TR').includes(q)),
    )
  }, [docs, query])

  const totalSize = useMemo(() => docs.reduce((s, d) => s + (d.size || 0), 0), [docs])

  // Onizlenen dokumandan turetilmis gereksinimlerin pasajlari (vurgulama icin).
  const sourceRanges = useMemo(() => {
    if (!previewTarget) return []
    return (requirements || [])
      .filter((r) => r.sourceDocumentId === previewTarget.id)
      .map((r) => ({ start: r.sourceStart, end: r.sourceEnd, label: r.text_id }))
  }, [requirements, previewTarget])

  /** Metin secimi -> ON-DOLU gereksinim formu (kayit addRequirement'tan gecer). */
  const handleCreateFromSelection = ({ text: selected, start, end }) => {
    // Ayni pasaj daha once kaynak olmus mu? UYARI amacli — ENGEL DEGIL.
    const overlapping = sourceRanges
      .filter((r) => Number.isInteger(r.start) && start < r.end && end > r.start)
      .map((r) => r.label)
    setDraft({
      source: {
        documentId: previewTarget.id,
        documentName: previewTarget.fileName,
        start,
        end,
        quote: selected,
        duplicateOf: overlapping.length ? overlapping.join(', ') : null,
      },
      initialValues: { title: deriveTitle(selected), description: selected },
    })
  }

  // --- Yükleme --------------------------------------------------------------
  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || [])
    if (!canUpload || uploading || files.length === 0) return
    setError(null)
    setNotice(null)

    const invalid = files.filter((f) => !ALLOWED_EXT.includes(extOf(f.name)))
    if (invalid.length) {
      setError(t('fileIntent.invalid', { name: invalid.map((f) => f.name).join(', ') }))
      return
    }
    const tooBig = files.filter((f) => f.size > MAX_SIZE)
    if (tooBig.length) {
      setError(t('docs.errSize', { name: tooBig.map((f) => f.name).join(', ') }))
      return
    }

    setUploading(true)
    setProgress(0)
    let done = 0
    let current = ''
    const failedExtraction = []
    try {
      // Birden fazla dosya seçilirse sırayla yüklenir; her biri kütüphaneye eklenir.
      for (const file of files) {
        current = file.name
        const created = await uploadDocument(
          activeProjectId,
          file,
          '',
          (p) => setProgress(Math.round(((done + p / 100) / files.length) * 100)),
          uploadLevel,
        )
        if (created?.textStatus === 'failed') failedExtraction.push(file.name)
        done += 1
      }
      setNotice(
        t('docs.uploaded', { count: files.length }) +
          (failedExtraction.length
            ? ' ' + t('docs.extractFailedNotice', { name: failedExtraction.join(', ') })
            : ''),
      )
      await reload()
      await refresh()
    } catch (e) {
      // Kismi basari: onceki dosyalar yuklendi — listeyi yine de tazele.
      if (done > 0) await reload().catch(() => {})
      setError(documentErrorMessage(e, t, 'docs.uploadError', current))
    } finally {
      setUploading(false)
      setProgress(0)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    if (!uploading) handleFiles(e.dataTransfer?.files)
  }

  // --- İndirme / silme ------------------------------------------------------
  const handleDownload = async (doc) => {
    setError(null)
    setBusyId(doc.id)
    try {
      const blob = await downloadDocument(activeProjectId, doc.id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = doc.fileName
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(documentErrorMessage(e, t, 'docs.downloadError', doc.fileName))
    } finally {
      setBusyId(null)
    }
  }

  // --- Gizlilik seviyesi degistirme (yalniz PM) ---------------------------------
  const applyLevel = async (doc, level, reason, scrubCitations = false) => {
    const res = await updateDocumentClearance(activeProjectId, doc.id, {
      clearanceLevel: level,
      reason,
      ...(scrubCitations ? { scrubCitations: true } : {}),
    })
    setDocs((prev) =>
      prev.map((d) =>
        d.id === doc.id ? { ...d, clearanceLevel: res?.clearanceLevel ?? level } : d,
      ),
    )
    setNotice(
      res?.scrubbed
        ? t('docs.clearanceScrubbed', { name: doc.fileName, n: res.scrubbed })
        : t('docs.clearanceChanged', { name: doc.fileName }),
    )
    await refresh()
  }

  const handleLevelChange = (doc, level) => {
    if (level === doc.clearanceLevel) return
    setError(null)
    setNotice(null)
    setClassifyTarget({ doc, level })
  }

  // Gerekçe alındıktan sonra uygulanır. CITATIONS_EXPOSED (409) gerekçeyi saklar, onay sonrası yeniden gönderir.
  const confirmClassify = async (reason) => {
    const { doc, level } = classifyTarget
    setBusyId(doc.id)
    try {
      await applyLevel(doc, level, reason)
      setClassifyTarget(null)
    } catch (e) {
      if (e?.status === 409 && e?.code === 'CITATIONS_EXPOSED') {
        setClassifyTarget(null)
        setScrubTarget({ doc, level, reason, requirements: e?.data?.requirements || [] })
      } else {
        throw e
      }
    } finally {
      setBusyId(null)
    }
  }

  const confirmScrub = async () => {
    const { doc, level, reason } = scrubTarget
    setScrubBusy(true)
    try {
      await applyLevel(doc, level, reason, true)
      setScrubTarget(null)
    } catch (e) {
      setScrubTarget(null)
      setError(e?.message || t('docs.clearanceError'))
    } finally {
      setScrubBusy(false)
    }
  }

  const canIngest = (doc) =>
    onNavigate &&
    can('ingest_document') &&
    (scanImage(doc.fileName) ||
      ['.pdf', '.docx', '.xlsx', '.csv', '.txt', '.md'].includes(extOf(doc.fileName)))
  const canExtract = (doc) =>
    !scanImage(doc.fileName) && ['ready', 'pending'].includes(doc.textStatus)
  const ingest = (doc) => onNavigate('ingestion', `doc=${encodeURIComponent(doc.id)}`)
  const fileActions = (doc) => {
    const busy = busyId === doc.id
    return [
      { key: 'preview', label: labels.preview, onSelect: () => openPreview(doc) },
      { key: 'intent', label: labels.intent, onSelect: () => setIntentFile(doc) },
      {
        key: 'download',
        label: labels.download,
        onSelect: () => handleDownload(doc),
        disabled: busy,
      },
      canExtract(doc) && {
        key: 'items',
        label:
          labels.items + (doc.textStatus === 'pending' ? ' · ' + t('docs.extract.pending') : ''),
        onSelect: () => openPreview(doc, 'items'),
      },
      canIngest(doc) && {
        key: 'ingest',
        label: scanImage(doc.fileName) ? labels.ocr : labels.ingest,
        onSelect: () => ingest(doc),
      },
      canClassify && {
        key: 'classify',
        label: labels.classify,
        disabled: busy,
        onSelect: () => document.getElementById(`file-level-${doc.id}`)?.focus(),
      },
      canDelete && {
        key: 'delete',
        label: labels.removeFile,
        disabled: busy,
        danger: true,
        separatorBefore: true,
        onSelect: () => handleDelete(doc),
      },
    ]
  }

  const handleDelete = (doc) => {
    setError(null)
    setDeleteTarget(doc)
  }
  const confirmDelete = async (reason) => {
    const doc = deleteTarget
    setBusyId(doc.id)
    try {
      await deleteDocument(activeProjectId, doc.id, reason)
      moveToBin(doc.id, false, true)
      setDocs((prev) => prev.filter((d) => d.id !== doc.id))
      setNotice(t('docs.deleted', { name: doc.fileName }))
      setDeleteTarget(null)
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Başlık + özet */}
      <div className="gx-page-bar">
        <h1 className="text-base font-bold text-slate-900 dark:text-white">
          {t('page.documentLibrary.title')}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('docs.summary', { count: docs.length, size: formatSize(totalSize) })}
        </p>
        <div className="relative min-w-0 flex-1 basis-48 sm:max-w-72">
          <IconSearch
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('docs.searchPh')}
            className="input w-full !pl-9"
          />
        </div>
      </div>

      {/* Yükleme alanı (tıkla veya sürükle-bırak) */}
      <div className="card p-4">
        {canUpload ? (
          <>
            <label className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              {t('docs.uploadClearance')}
              <UploadClearanceSelect
                value={uploadLevel}
                onChange={setUploadLevel}
                disabled={uploading}
                testId="upload-clearance"
                className="input !w-auto"
              />
            </label>
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              multiple
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
              data-testid="document-file-input"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={
                'flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors disabled:opacity-60 ' +
                (dragOver
                  ? 'border-brand-500 bg-brand-50/70 dark:border-brand-400 dark:bg-brand-900/20'
                  : 'border-slate-300 bg-slate-50 hover:border-brand-400 hover:bg-brand-50/50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-brand-500')
              }
            >
              {uploading ? (
                <IconLoader size={26} className="animate-spin text-brand-500" />
              ) : (
                <IconUpload size={26} className="text-brand-500" />
              )}
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {uploading ? t('docs.uploading', { p: progress }) : t('docs.uploadBtn')}
              </span>
              <span className="text-xs text-slate-400">{t('fileIntent.uploadHint')}</span>
              <span className="text-xs text-slate-400">{t('fileIntent.formats')}</span>
            </button>

            {uploading && (
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm">{t('importUx.noUpload')}</p>
        )}
        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-300"
          >
            <IconAlert size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && !error && (
          <div
            role="status"
            className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300"
          >
            {notice}
          </div>
        )}
      </div>

      {fileId && !loading && !loadFailed && !linkedFile && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-ui-surface-2 px-4 py-3 text-sm text-ui-text">
          <span role="status">{t('palette.fileUnavailable')}</span>
          <button type="button" className="btn-ghost btn-sm" onClick={clearFileLink}>
            {t('common.close')}
          </button>
        </div>
      )}

      {/* Kütüphane listesi */}
      <div className="card overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-3 py-16 text-slate-400">
            <IconLoader size={20} className="animate-spin" />
            <span className="text-sm">{t('docs.loading')}</span>
          </div>
        ) : loadFailed && (fileId || docs.length === 0) ? (
          <div
            role="alert"
            data-testid="docs-load-error"
            className="flex flex-col items-center justify-center gap-3 py-16 text-center"
          >
            <IconAlert size={32} className="text-rose-500" />
            <p className="max-w-md text-sm text-slate-600 dark:text-slate-300">
              {error || t('docs.loadError')}
            </p>
            <button
              type="button"
              className="btn-secondary"
              onClick={reload}
              data-testid="docs-retry"
            >
              {t('app.retry')}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-400">
            <IconDoc size={40} />
            <h3 className="text-lg font-semibold text-slate-600 dark:text-slate-300">
              {docs.length === 0 ? t('docs.emptyTitle') : t('docs.noMatch')}
            </h3>
            <p className="max-w-md text-center text-sm">
              {docs.length === 0 ? t('fileIntent.formats') : t('docs.noMatchDesc')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50">
                <tr>
                  <th scope="col" className="sticky left-0 bg-ui-surface-2">
                    <span className="sr-only">{t('docs.thActions')}</span>
                  </th>
                  <th
                    scope="col"
                    className="w-full min-w-[11rem] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thName')}
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thType')}
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thSize')}
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thExtraction')}
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thClearance')}
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thUploadedBy')}
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thUploadedAt')}
                  </th>
                  <th
                    scope="col"
                    className="px-6 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    {t('docs.thActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {filtered.map((doc) => (
                  <tr
                    key={doc.id}
                    data-motion-doc={doc.id}
                    {...actionTarget}
                    aria-keyshortcuts="Shift+F10"
                    tabIndex={0}
                    className="ui-focus hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="sticky left-0 z-10 bg-ui-surface px-1 text-center">
                      <ContextActions
                        label={doc.fileName}
                        items={fileActions(doc)}
                        testId={`file-actions-${doc.id}`}
                      />
                    </td>
                    <td className="w-full min-w-[11rem] max-w-0 px-6 py-4">
                      {/* Dosya adina tiklayinca sayfa-ici onizleme acilir. */}
                      <button
                        type="button"

                        onClick={() => openPreview(doc)}
                        title={t('docs.preview')}
                        className="group flex w-full items-center gap-3 text-left"
                      >
                        <IconDoc
                          size={18}
                          className="shrink-0 text-slate-400 group-hover:text-brand-500"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900 group-hover:text-brand-600 group-hover:underline dark:text-white dark:group-hover:text-brand-400">
                            {doc.fileName}
                          </div>
                          {doc.description && (
                            <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                              {doc.description}
                            </div>
                          )}
                        </div>
                      </button>
                    </td>
                    <td className="px-4 py-4">
                      <TypeBadge ext={doc.ext} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-slate-600 dark:text-slate-400">
                      {formatSize(doc.size)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      {scanImage(doc.fileName) ? (
                        t('fileIntent.image')
                      ) : (
                        <ExtractionBadge status={doc.textStatus} t={t} />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      {canClassify ? (
                        <select
                          id={`file-level-${doc.id}`}
                          value={doc.clearanceLevel ?? 1}
                          disabled={busyId === doc.id}
                          onChange={(e) => handleLevelChange(doc, Number(e.target.value))}
                          title={t('docs.changeClearance')}
                          aria-label={t('docs.changeClearance')}
                          data-testid={`doc-clearance-${doc.id}`}
                          className="input !w-auto !py-1 text-xs"
                        >
                          {clearanceChoices(doc.clearanceLevel).map((l) => (
                            <option key={l} value={l}>
                              {clearanceDisplay(l, t)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <ClearanceBadge level={doc.clearanceLevel ?? 1} t={t} />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-slate-600 dark:text-slate-400">
                      {doc.uploadedBy || t('common.unknown')}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-sm text-slate-600 dark:text-slate-400">
                      {formatDateTime(doc.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openPreview(doc)}
                          className="btn-ghost btn-sm"
                          title={t('docs.preview')}
                          data-testid={`preview-${doc.id}`}
                        >
                          <IconEye size={17} />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          data-testid={`use-${doc.id}`}
                          onClick={() => setIntentFile(doc)}
                        >
                          {t('fileIntent.use')}
                        </button>
                        {canExtract(doc) && (
                          <button
                            onClick={() => openPreview(doc, 'items')}
                            className="btn-ghost btn-sm"
                            title={t('fileIntent.extract')}
                            aria-label={t('fileIntent.extract')}
                            data-testid={`items-${doc.id}`}
                          >
                            <IconList size={17} />{' '}
                            {spreadsheet(doc.fileName) && t('fileIntent.extract')}
                          </button>
                        )}
                        {/* Önizleme ve kullanıcı onayı gerektiren içe aktarma akışı. */}
                        {canIngest(doc) && (
                          <button
                            onClick={() => ingest(doc)}
                            className="btn-ghost btn-sm whitespace-nowrap text-xs font-semibold"
                            title={t(
                              scanImage(doc.fileName)
                                ? 'fileIntent.ocr'
                                : 'fileIntent.ingest.effect',
                            )}
                            data-testid={`ingest-${doc.id}`}
                          >
                            {t(
                              scanImage(doc.fileName)
                                ? 'fileIntent.ocr'
                                : 'fileIntent.ingest.title',
                            )}
                          </button>
                        )}
                        {/* AI analizi: dokumanin metnini sunucu okur (gizlilik sunucuda). */}
                        {onNavigate && !scanImage(doc.fileName) && doc.textStatus === 'ready' && (
                          <button
                            onClick={() =>
                              onNavigate('documents', `doc=${encodeURIComponent(doc.id)}`)
                            }
                            className="btn-ghost btn-sm"
                            title={t('docs.analyzeAi')}
                            aria-label={t('docs.analyzeAi')}
                            data-testid={`analyze-${doc.id}`}
                          >
                            <IconSparkle size={17} />
                          </button>
                        )}
                        <button
                          onClick={() => handleDownload(doc)}
                          disabled={busyId === doc.id}
                          className="btn-ghost btn-sm"
                          title={t('docs.download')}
                        >
                          <IconDownload size={17} />
                        </button>

                        {canDelete && (
                          <button
                            onClick={() => handleDelete(doc)}
                            disabled={busyId === doc.id}
                            className="btn-ghost btn-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20"
                            title={t('docs.delete')}
                          >
                            <IconTrash size={17} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {intentFile && (
        <FileIntentDialog
          storedFile={intentFile}
          onNavigate={onNavigate}
          onClose={() => setIntentFile(null)}
          onChanged={() => {
            setNotice(t('fileIntent.changed'))
            void refresh()
          }}
        />
      )}
      <DocumentPreviewModal
        key={previewTarget?.id}
        open={Boolean(previewTarget)}
        doc={previewTarget}
        projectId={activeProjectId}
        onClose={closePreview}
        onDownload={handleDownload}
        onCreateRequirement={handleCreateFromSelection}
        sourceRanges={sourceRanges}
        enableBulkItems
        initialMode={linkedFile ? null : localPreview?.mode}
      />
      {/* Ardisik secim: form kapaninca onizleme ACIK kalir ve metindeki konum
          korunur (goruntuleyici yeniden yuklenmez). */}
      <RequirementForm
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        source={draft?.source}
        initialValues={draft?.initialValues}
        pageConfig={{
          // Dokuman kutuphanesi bir hiyerarsi sayfasi degil: tip kilitli degil,
          // kullanici dort gereksinim tipinden birini secer.
          typeOptions: model.reqTypes(),
          lockedType: null,
          addLabel: t('docsel.formTitle'),
        }}
      />
      <Modal
        open={Boolean(scrubTarget)}
        onClose={scrubBusy ? () => {} : () => setScrubTarget(null)}
        title={t('docs.scrubTitle')}
        maxWidth="max-w-lg"
        footer={
          <>
            <button
              type="button"
              className="btn-danger"
              disabled={scrubBusy}
              onClick={confirmScrub}
              data-testid="scrub-confirm"
            >
              {t('docs.scrubConfirm')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={scrubBusy}
              onClick={() => setScrubTarget(null)}
              data-testid="scrub-cancel"
            >
              {t('form.cancel')}
            </button>
          </>
        }
      >
        {scrubTarget && (
          <div className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
            <p>
              {t('docs.scrubBody', {
                name: scrubTarget.doc.fileName,
                level: clearanceDisplay(scrubTarget.level, t),
              })}
            </p>
            <ul data-testid="scrub-requirements" className="flex flex-wrap gap-1.5">
              {scrubTarget.requirements.map((r) => (
                <li
                  key={r.id}
                  className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-slate-800"
                >
                  {r.text_id}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
      <ReasonModal
        open={Boolean(classifyTarget)}
        onClose={() => setClassifyTarget(null)}
        onConfirm={confirmClassify}
        title={t('classify.reason.title')}
        itemLabel={classifyTarget?.doc?.fileName}
        hint={t('classify.reason.hint')}
        placeholder={t('classify.reason.placeholder')}
        confirmLabel={t('classify.reason.confirm')}
        tone="primary"
      />
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={deleteTarget?.fileName}
        title={t('trashPlus.moveFile')}
        warning={
          <>
            {t('trashPlus.fileWarning')}
            {deleteTarget && (
              <div className="mt-1">
                {labels.uses} ·{' '}
                {(requirements || []).filter((r) => r.sourceDocumentId === deleteTarget.id).length}
              </div>
            )}
          </>
        }
        hint={t('trashPlus.deleteHint')}
        confirmLabel={t('trashPlus.move')}
      />
    </div>
  )
}
