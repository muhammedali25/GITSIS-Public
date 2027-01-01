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
import { formatBytes } from '../utils/formatBytes.js'
import { getUiLang } from '../utils/uiLang.js'
import LoadError from '../components/common/LoadError.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import Modal from '../components/common/Modal.jsx'
import { ClearanceBadge } from '../components/common/Badge.jsx'
import { clearanceChoices, clearanceDisplay } from '../utils/clearance.js'
import UploadClearanceSelect from '../components/common/UploadClearanceSelect.jsx'
import FileIntentDialog from '../components/common/FileIntentDialog.jsx'
import { libraryAccept, scanImage } from '../services/fileIntentService.js'
import { libraryFile } from '../utils/libraryFile.js'
import DocumentPreviewModal from '../components/common/DocumentPreviewModal.jsx'
import RequirementForm from '../components/requirements/RequirementForm.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { documentMenus } from '../i18n/documentMenus.js'
import { corruptText, isCorruptError, packageState } from '../utils/corruptFile.js'
import { deriveTitle } from '../components/documents/DocumentTextView.jsx'
import useDataModel from '../hooks/useDataModel.js'
import { useExpertModule } from '../hooks/useExpertModules.js'
import {
  IconDoc,
  IconUpload,
  IconSearch,
  IconAlert,
  IconSparkle,
} from '../components/common/Icons.jsx'
import DropZone from '../components/common/DropZone.jsx'
import PageBar from '../components/common/PageBar.jsx'
import { LIST_HEAD, TABLE, TD, TD_TOOL, TH } from '../components/common/pageClasses.js'
import { Button, EmptyState, Input, Select, SkeletonRows } from '../components/ui/index.js'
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
  return formatBytes(Number(bytes) || 0, getUiLang())
}

/**
 * Sunucu hatasini (apiClient `toError`: .status/.code/.message) yerel, anlasilir
 * mesaja cevirir. Boyut (413) ve sure (408/504) sinirlari ayri anlatilir; sunucu
 * metni Turkce-ASCII oldugu icin bilinen durumlarda kullanilmaz.
 */
export function documentErrorMessage(e, t, fallbackKey, fileName) {
  const st = e?.status
  const name = fileName ? ` (${fileName})` : ''
  if (fileName && isCorruptError(e)) return corruptText(t, fileName)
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
  // Yalnız dikkat isteyen durum renklidir; sorunsuz satır sakin kalır.
  return (
    <span
      data-testid="extraction-badge"
      data-status={key}
      title={t(`docs.extract.${key}.hint`)}
      className={`flex h-5 items-center gap-1 ${key === 'failed' ? 'font-semibold text-ui-warn' : ''}`}
    >
      {key === 'failed' && <IconAlert size={14} />}
      {t(`docs.extract.${key}`)}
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
  const aiOn = useExpertModule('ai', activeProjectId)
  const fileRef = useRef(null)

  const [rows, setRows] = useState([])
  const docs = useMemo(() => rows.map((row) => libraryFile(row, t)), [rows, t])
  const [fetching, setFetching] = useState(true)
  const [requestedFile, setRequestedFile] = useState(fileId)
  const loading = fetching || Boolean(fileId && fileId !== requestedFile)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState(null)
  const [loadFailed, setLoadFailed] = useState(null)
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
  // Dokümanlardan gelen resimler istenince listelenir. Bağlantı bir resme gidiyorsa açılır.
  const [showImages, setShowImages] = useState(false)
  useEffect(() => {
    if (linkedFile?.derivedIndex) setShowImages(true)
  }, [linkedFile])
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
      const list = await listDocuments(activeProjectId)
      if (id !== requestId.current) return
      if (!Array.isArray(list)) throw new Error(t('docs.loadError'))
      setRows(list)
      setError(null)
      setLoadFailed(null)
    } catch (e) {
      if (id !== requestId.current) return
      setError(documentErrorMessage(e, t, 'docs.loadError'))
      setLoadFailed(e)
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

  const found = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR')
    if (!q) return docs
    return docs.filter((d) =>
      [d.fileName, d.storedName, d.description, d.uploadedBy]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase('tr-TR').includes(q)),
    )
  }, [docs, query])
  const listed = (d) => showImages || !d.derivedIndex
  const filtered = found.filter(listed)
  const counted = docs.filter(listed)
  const totalSize = counted.reduce((s, d) => s + (d.size || 0), 0)
  const empty = !loading && !loadFailed && docs.length === 0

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
    const sound = []
    const corrupt = [] // açılamayan dosya yüklenmez, seçimdeki sağlam dosyalar yüklenir
    try {
      for (const file of files)
        if ((await packageState(file)) === 'corrupt') corrupt.push(corruptText(t, file.name))
        else sound.push(file)
      if (!sound.length) {
        setError(corrupt.join(' '))
        return
      }
      // Birden fazla dosya seçilirse sırayla yüklenir; her biri kütüphaneye eklenir.
      for (const file of sound) {
        current = file.name
        const created = await uploadDocument(
          activeProjectId,
          file,
          '',
          (p) => setProgress(Math.round(((done + p / 100) / sound.length) * 100)),
          uploadLevel,
        )
        if (created?.textStatus === 'failed') failedExtraction.push(file.name)
        done += 1
      }
      const uploaded =
        t('docs.uploaded', { count: sound.length }) +
        (failedExtraction.length
          ? ' ' + t('file.corrupt.stored', { name: failedExtraction.join(', ') })
          : '')
      setNotice(uploaded)
      await reload()
      await refresh()
      // Hata varken bildirim çizilmez, sağlam dosyaların yüklendiği hatanın yanında söylenir.
      if (corrupt.length) setError([...corrupt, uploaded].join(' '))
    } catch (e) {
      // Kismi basari: onceki dosyalar yuklendi — listeyi yine de tazele.
      if (done > 0) await reload().catch(() => {})
      setError([...corrupt, documentErrorMessage(e, t, 'docs.uploadError', current)].join(' '))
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
      return true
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
    setRows((prev) =>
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
      // Metni sunucu okur, gizlilik kuralı da orada uygulanır.
      onNavigate &&
        aiOn &&
        !scanImage(doc.fileName) &&
        doc.textStatus === 'ready' && {
          key: 'analyze',
          label: t('docs.analyzeAi'),
          icon: <IconSparkle size={16} />,
          onSelect: () => onNavigate('documents', `doc=${encodeURIComponent(doc.id)}`),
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
        // Sunucu bu resmi hiçbir zaman sildirmez, bunu gerekçe yazmadan önce söyle.
        disabled: busy || Boolean(doc.derivedIndex),
        reason: doc.derivedIndex ? t('docs.derived.noDelete') : undefined,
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
      setRows((prev) => prev.filter((d) => d.id !== doc.id))
      setNotice(
        <>
          {t('docs.deleted', { name: doc.fileName })}
          {onNavigate && can('delete') && can('read') && (
            <button
              type="button"
              className="ui-focus ml-2 font-semibold underline"
              onClick={() => onNavigate('trash', 'tab=file')}
            >
              {lang === 'en'
                ? 'Open Trash · Files and Images'
                : 'Çöp kutusunu aç · Dosyalar ve görseller'}
            </button>
          )}
        </>,
      )
      setDeleteTarget(null)
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-3">
      <PageBar title={t('page.documentLibrary.title')}>
        {docs.length > 0 && (
          <>
            <p className="text-[13px] text-ui-text-2">
              {t('docs.summary', { count: counted.length, size: formatSize(totalSize) })}
            </p>
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-ot-arama=""
              placeholder={t('docs.searchPh')}
              aria-label={t('docs.searchPh')}
              className="sm:!h-[--ui-h-bar] sm:ml-auto sm:!w-80"
            />
          </>
        )}
      </PageBar>

      {/* Alanın dışında durur: liste yüklenince alan biçim değiştirir, seçim penceresi açıkken dosya
          alanı yenilenirse seçilen dosyalar kaybolurdu. */}
      {canUpload && (
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => handleFiles(e.target.files)}
          data-testid="document-file-input"
        />
      )}
      {canUpload ? (
        <DropZone
          data-testid="document-drop"
          over={dragOver}
          compact={!empty}
          progress={uploading ? progress : null}
          onPick={uploading ? null : () => fileRef.current?.click()}
          title={
            <span className="font-semibold text-ui-text">
              {uploading
                ? t('docs.uploading', { p: progress })
                : t(empty ? 'docs.emptyTitle' : 'nav2.imp.drop')}
            </span>
          }
          hint={
            <span className="text-ui-text-2">
              {empty && <span className="block">{t('nav2.imp.drop')}</span>}
              {t('fileIntent.formats')}
            </span>
          }
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
          }}
          onDrop={onDrop}
        >
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-2 text-[13px] text-ui-text-2">
              <span className="shrink-0">{t('docs.uploadClearance')}</span>
              <UploadClearanceSelect
                value={uploadLevel}
                onChange={setUploadLevel}
                disabled={uploading}
                testId="upload-clearance"
              />
            </label>
            <Button
              loading={uploading}
              progress={progress}
              onClick={() => fileRef.current?.click()}
            >
              <IconUpload size={16} /> {t('nav2.imp.pick')}
            </Button>
          </div>
        </DropZone>
      ) : (
        <p className="card px-4 py-3 text-[13px] text-ui-text-2">{t('importUx.noUpload')}</p>
      )}
      {error && !(loadFailed && docs.length === 0) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-ui-err-bg px-4 py-3 text-[13px] text-ui-err"
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <div role="status" className="rounded-xl bg-ui-ok-bg px-4 py-3 text-[13px] text-ui-ok">
          {notice}
        </div>
      )}

      {fileId && !loading && !loadFailed && !linkedFile && (
        <div className="card flex items-center justify-between gap-3 px-4 py-2 text-[13px] text-ui-text">
          <span role="status">{t('palette.fileUnavailable')}</span>
          <Button variant="ghost" size="sm" onClick={clearFileLink}>
            {t('common.close')}
          </Button>
        </div>
      )}

      {/* Dosya yokken yükleme alanı boş durumu da söyler, ikinci bir boş kutu çizilmez. */}
      {!(empty && canUpload) && (
        <div className="card overflow-hidden">
          {!loading && docs.some((d) => d.derivedIndex) && (
            <label className={`${LIST_HEAD} text-[13px] text-ui-text`}>
              <input
                type="checkbox"
                checked={showImages}
                onChange={(e) => setShowImages(e.target.checked)}
              />
              {t('docs.derived.show', { n: found.filter((d) => d.derivedIndex).length })}
            </label>
          )}
          {loading ? (
            <SkeletonRows rows={4} label={t('docs.loading')} />
          ) : loadFailed && (fileId || docs.length === 0) ? (
            <LoadError
              error={loadFailed}
              title={t('docs.loadError')}
              onRetry={reload}
              testId="docs-load-error"
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={docs.length === 0 ? <IconDoc size={32} /> : <IconSearch size={32} />}
              title={docs.length === 0 ? t('docs.emptyTitle') : t('docs.noMatch')}
              hint={docs.length > 0 && t('docs.noMatchDesc')}
              action={
                docs.length > 0 &&
                onNavigate && (
                  <p className="text-[13px] text-ui-text-2">
                    {t('docs.noPublished')}{' '}
                    <button
                      type="button"
                      className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
                      onClick={() => onNavigate('snapshots', 'kind=document')}
                    >
                      {t('docs.openVersions')}
                    </button>
                  </p>
                )
              }
            />
          ) : (
            <div className="relative overflow-x-auto">
              <table className={TABLE}>
                <thead className="border-b border-ui-line bg-ui-surface-2">
                  <tr className="h-9 text-xs">
                    {[
                      'thName',
                      'thType',
                      'thSize',
                      'thExtraction',
                      'thClearance',
                      'thUploadedBy',
                      'thUploadedAt',
                    ].map((key) => (
                      <th
                        key={key}
                        scope="col"
                        className={`${TH} ${key === 'thName' ? 'w-full min-w-[11rem]' : ''}`}
                      >
                        {t(`docs.${key}`)}
                      </th>
                    ))}
                    <th scope="col">
                      <span className="sr-only">{t('docs.thActions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {filtered.map((doc) => (
                    <tr
                      key={doc.id}
                      data-motion-doc={doc.id}
                      {...actionTarget}
                      aria-keyshortcuts="Shift+F10"
                      tabIndex={0}
                      className="ui-focus hover:bg-ui-surface-2"
                    >
                      <td className={`w-full min-w-[11rem] max-w-0 ${TD}`}>
                        {/* Dosya adina tiklayinca sayfa-ici onizleme acilir. */}
                        <button
                          type="button"
                          onClick={() => openPreview(doc)}
                          title={doc.storedName || doc.fileName}
                          className="ui-focus group flex w-full items-start gap-3 rounded text-left"
                        >
                          <IconDoc size={16} className="mt-0.5 shrink-0 text-ui-text-3" />
                          <span className="min-w-0">
                            <span className="line-clamp-2 break-words font-semibold text-ui-text group-hover:underline">
                              {doc.fileName}
                            </span>
                            {doc.description && (
                              <span className="block truncate text-xs text-ui-text-3">
                                {doc.description}
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <td className={TD}>
                        {(doc.ext || '').replace('.', '').toLocaleUpperCase('en') || '—'}
                      </td>
                      <td className={`whitespace-nowrap tabular-nums ${TD}`}>
                        {formatSize(doc.size)}
                      </td>
                      <td className={`whitespace-nowrap ${TD}`}>
                        {scanImage(doc.fileName) ? (
                          t('fileIntent.image')
                        ) : (
                          <ExtractionBadge status={doc.textStatus} t={t} />
                        )}
                      </td>
                      <td className={`whitespace-nowrap ${canClassify ? TD_TOOL : TD}`}>
                        {canClassify ? (
                          <Select
                            id={`file-level-${doc.id}`}
                            value={doc.clearanceLevel ?? 1}
                            disabled={busyId === doc.id}
                            onChange={(e) => handleLevelChange(doc, Number(e.target.value))}
                            title={t('docs.changeClearance')}
                            aria-label={t('docs.changeClearance')}
                            data-testid={`doc-clearance-${doc.id}`}
                            className="!w-auto"
                          >
                            {clearanceChoices(doc.clearanceLevel).map((l) => (
                              <option key={l} value={l}>
                                {clearanceDisplay(l, t)}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <ClearanceBadge level={doc.clearanceLevel ?? 1} t={t} />
                        )}
                      </td>
                      <td className={`whitespace-nowrap ${TD}`}>
                        {doc.uploadedBy || t('common.unknown')}
                      </td>
                      <td className={`whitespace-nowrap tabular-nums ${TD}`}>
                        {formatDateTime(doc.createdAt)}
                      </td>
                      {/* Tablo yatay kaydığında işlemler sağda kalır. */}
                      <td className="sticky right-0 z-[1] px-2 py-1.5 align-top max-lg:bg-ui-surface [&>*]:align-top">
                        <ContextActions
                          label={doc.fileName}
                          items={fileActions(doc)}
                          testId={`file-actions-${doc.id}`}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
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
