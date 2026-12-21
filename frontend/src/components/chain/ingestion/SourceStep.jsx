import FileIntentDialog from '../../common/FileIntentDialog.jsx'
import { scanImage, spreadsheet } from '../../../services/fileIntentService.js'
// ============================================================================
//  SourceStep.jsx — Adım 1: kaynak belge (kütüphaneden ya da yükleme) ve isteğe bağlı
//  "daha önce içe alınan belgenin yeni revizyonu". Başlat -> POST /ingestions.
//  OCR (sözleşme Bölüm 13): taranmış belge/görüntü sunucuda çevrimdışı okunur.
//    - OCR_REQUIRED (sunucuda OCR yok): ayrı açıklama ekranı (OcrRequired) + yöneticinin kuracağı şeyler.
//    - 202 OCR_IN_PROGRESS: bu adımda ilerleme (sayfa x/y) gösterilir, GET /documents/:id/ocr yoklanır;
//      bitince aynı POST /ingestions tekrarlanır. Düşük güvenli sayfa varsa uyarı gösterilip onay beklenir.
//    - ocr_failed: neden + "Yeniden dene".
//  OCR uçları apiClient üzerinden doğrudan çağrılır (chainService'e dokunmadan).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../../../services/apiClient.js'
import { Badge, Button } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import { listDocuments, uploadDocument } from '../../../services/dataService.js'
import * as chain from '../../../services/chainService.js'
import ImageRescan from './ImageRescan.jsx'
import { importError } from './importError.js'
import { acceptsIngestion, isDedicatedType, isListedType } from '../../../utils/docTypeFeatures.js'
import { ErrorBanner } from '../ChainUi.jsx'
import { formatDateTime } from '../../../utils/format.js'
import CaptureRuleSelector from '../../capture/CaptureRuleSelector.jsx'
import UploadClearanceSelect from '../../common/UploadClearanceSelect.jsx'
import OcrWarnings, { warningPages } from './OcrWarnings.jsx'
import TableColumnsPanel from './TableColumnsPanel.jsx'
import { formatPercent } from '../../../utils/percent.js'
import { getModel } from '../../../utils/dataModelStore.js'

export function isTestTarget(type) {
  return (
    type?.authoringPurpose === 'test' ||
    type?.role === 'test-description' ||
    (type?.nodeKinds?.includes('testItem') && !type.nodeKinds.includes('requirement'))
  )
}

// An omitted typeKey creates a dedicated requirement type only when the entire
// catalog is empty or dedicated. A filtered-out shared type still counts.
export function newImportTargets(catalog) {
  const onDemand = Array.isArray(catalog) && catalog.every(isDedicatedType)
  const types = (catalog || []).filter(
    (type) =>
      type?.key &&
      type.isActive &&
      !type.generated &&
      !isDedicatedType(type) &&
      isListedType(type) &&
      acceptsIngestion(type) &&
      !isTestTarget(type) &&
      !['test-plan', 'report'].includes(type.role) &&
      (!type.authoringPurpose || type.authoringPurpose === 'requirement') &&
      !type.testTypes?.length &&
      (!type.nodeKinds?.length ||
        (type.nodeKinds.includes('requirement') && !type.nodeKinds.includes('testItem'))),
  )
  return { types, onDemand }
}

export function canAddToTarget(can, type) {
  return Boolean(getModel().authoringType(isTestTarget(type) ? 'test' : 'requirement', can))
}

export function revisionThreshold(value) {
  const raw = String(value ?? '')
    .trim()
    .replace(',', '.')
  if (!raw) return 0.6
  const n = Number(raw)
  return /^(?:0*1(?:\.0+)?|0*\.\d+)$/.test(raw) && n > 0 && n <= 1 ? n : null
}

const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.tif', '.tiff']
const ACCEPT = '.pdf,.docx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.tif,.tiff'
const EXTS = ['.pdf', '.docx', '.xlsx', '.csv', '.txt', '.md', ...IMAGE_EXTS]
export const OCR_POLL_MS = 2000
const NO_DEFS = []
const OCR_MAX_POLL_ERRORS = 5

// OCR uçları (sözleşme 13.3). Ham HTTP yalnız apiClient içindedir.
const ocrApi = {
  status: (pid) => api.get(`/projects/${pid}/documents/ocr/status`),
  view: (pid, id) => api.get(`/projects/${pid}/documents/${id}/ocr`),
  retry: (pid, id) => api.post(`/projects/${pid}/documents/${id}/ocr`, { retry: true }),
  cancel: (pid, id) => api.del(`/projects/${pid}/documents/${id}/ocr`),
}
const OCR_ERROR_CODES = [
  'OCR_ENGINE_FAILED',
  'OCR_TIMEOUT',
  'OCR_PAGE_LIMIT',
  'OCR_IMAGE_TOO_LARGE',
  'OCR_INVALID_INPUT',
  'OCR_PDF_UNSUPPORTED',
  'OCR_EMPTY',
  'OCR_TEXT_EXISTS',
  'OCR_CANCELLED',
  'OCR_INTERRUPTED',
  'OCR_UNAVAILABLE',
  'OCR_QUEUE_FULL',
]
const ocrErrorText = (err, t) =>
  err?.code && OCR_ERROR_CODES.includes(err.code)
    ? t(`chain.ing.ocr.err.${err.code}`)
    : t('chain.ing.ocr.err.generic')
const MAX_SIZE = 20 * 1024 * 1024
const extOf = (n) => {
  const i = String(n || '').lastIndexOf('.')
  return i < 0 ? '' : n.slice(i).toLowerCase()
}
const sizeOf = (b) => {
  const n = Number(b) || 0
  return n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(0)} KB`
      : `${(n / 1048576).toFixed(1)} MB`
}

/** Sunucu OCR motoru durumu -> yöneticiye ne kurulacağını söyleyen ileti anahtarı. */
function engineMessage(engine, t) {
  if (!engine) return ''
  const langs = (engine.languages?.missing || []).join(', ')
  const key = {
    missing_tesseract: 'chain.ing.ocr.engine.missing_tesseract',
    missing_language: 'chain.ing.ocr.engine.missing_language',
    available_images_only: 'chain.ing.ocr.engine.available_images_only',
    disabled: 'chain.ing.ocr.engine.disabled',
    available: 'chain.ing.ocr.engine.available',
  }[engine.state]
  return key ? t(key, { langs }) : ''
}

export function OcrRequired({ proposal, onRetry, onBack, busy, loadEngine }) {
  const { t } = useLang()
  const pages = proposal?.summary?.pages
  const projectId = proposal?.projectId
  const [engine, setEngine] = useState(null)
  useEffect(() => {
    // Yalnız proje bilinirse sorulur (kimlik yoksa sessizce atlanır); hata arayüzü bozmaz.
    if (!projectId && !loadEngine) return undefined
    let off = false
    Promise.resolve()
      .then(() => (loadEngine ? loadEngine() : ocrApi.status(projectId)))
      .then((e) => {
        if (!off) setEngine(e || null)
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId, loadEngine])
  const engineText = engineMessage(engine, t)
  return (
    <div
      data-testid="ocr-required"
      role="alert"
      className="mx-auto mt-6 max-w-2xl rounded-lg border border-ui-warn/50 bg-ui-warn-bg p-5 text-ui-text"
    >
      <h2 className="text-base font-bold text-ui-warn">{t('chain.ing.ocr.title')}</h2>
      <p className="mt-1 text-[13px] font-semibold">{proposal?.sourceFileName}</p>
      <p className="mt-2 text-[13px] leading-relaxed">
        {t('chain.ing.ocr.body', { pages: pages ?? '?' })}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed">
        <li>{t('chain.ing.ocr.tip1')}</li>
        <li>{t('chain.ing.ocr.tip2')}</li>
        <li>{t('chain.ing.ocr.tip3')}</li>
      </ul>
      {engineText && (
        <div
          data-testid="ocr-engine"
          className="mt-3 rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px] leading-relaxed"
        >
          <p className="font-semibold">{t('chain.ing.ocr.engine.title')}</p>
          <p className="mt-0.5">{engineText}</p>
        </div>
      )}
      <p className="mt-2 text-[12px] text-ui-text-2">{t('chain.ing.ocr.draftKept')}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="primary" onClick={onBack} data-testid="ocr-other-file">
          {t('chain.ing.ocr.otherFile')}
        </Button>
        <Button onClick={onRetry} loading={busy} data-testid="ocr-retry">
          {t('chain.ing.ocr.retry')}
        </Button>
      </div>
    </div>
  )
}

/** OCR işi paneli: ilerleme / hata / düşük güven uyarısı (sözleşme 13.2). */
function OcrJobPanel({ job, onRetry, onCancel, onContinue, onDismiss, continuing }) {
  const { t } = useLang()
  const v = job.view || {}
  const total = Number(v.pagesTotal) || 0
  const done = Math.min(Number(v.pagesDone) || 0, total || Number.MAX_SAFE_INTEGER)
  const pct = total ? Math.round((done / total) * 100) : 0
  const review = warningPages(v).size > 0
  if (v.state === 'ocr_failed')
    return (
      <div
        role="alert"
        data-testid="ocr-failed"
        className="rounded-lg border border-ui-err/50 bg-ui-err-bg p-4 text-[13px] text-ui-text"
      >
        <h3 className="font-bold text-ui-err">{t('chain.ing.ocr.failed.title')}</h3>
        <p className="mt-1 font-semibold">{job.fileName}</p>
        <p className="mt-1" data-testid="ocr-failed-reason">
          {ocrErrorText(v.error, t)}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={onRetry}
            loading={continuing}
            data-testid="ocr-job-retry"
          >
            {t('chain.ing.ocr.retry')}
          </Button>
          <Button disabled={continuing} onClick={onDismiss} data-testid="ocr-job-dismiss">
            {t('chain.ing.ocr.otherFile')}
          </Button>
        </div>
      </div>
    )
  if (v.state === 'ocr_done')
    return (
      <div
        role="alert"
        data-testid="ocr-low-confidence"
        className="rounded-lg border border-ui-warn/50 bg-ui-warn-bg p-4 text-[13px] text-ui-text"
      >
        <h3 className="font-bold text-ui-warn">
          {review ? t('importUx.review') : t('chain.ing.ocr.running.title')}
        </h3>
        <p className="mt-1 break-all font-semibold">{job.fileName}</p>
        <p className="mt-1">
          {t('chain.ing.ocr.done', {
            pages: v.pagesTotal ?? '?',
            conf: v.meanConfidence ?? '—',
          })}
        </p>
        <OcrWarnings view={v} />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={onContinue}
            loading={continuing}
            data-testid="ocr-continue"
          >
            {t(review ? 'chain.ing.ocr.low.continue' : 'app.retry')}
          </Button>
          <Button disabled={continuing} onClick={onDismiss}>
            {t('chain.ing.ocr.otherFile')}
          </Button>
        </div>
      </div>
    )
  return (
    <div
      role="status"
      data-testid="ocr-progress"
      className="rounded-lg border border-ui-line bg-ui-surface p-4 text-[13px] text-ui-text"
    >
      <h3 className="font-bold">{t('chain.ing.ocr.running.title')}</h3>
      <p className="mt-1 font-semibold">{job.fileName}</p>
      <p className="mt-1" data-testid="ocr-progress-text">
        {v.state === 'ocr_pending' || !total
          ? t('chain.ing.ocr.pending')
          : t('chain.ing.ocr.running', { done, total })}
      </p>
      <div
        role="progressbar"
        aria-label={t('chain.ing.ocr.running.title')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={total ? pct : undefined}
        className="mt-2 h-2 w-full overflow-hidden rounded bg-ui-surface-2"
      >
        <div
          className={`h-full bg-ui-accent ${total ? 'motion-safe:transition-all' : 'motion-safe:animate-pulse'}`}
          style={{ width: total ? `${pct}%` : '100%' }}
        />
      </div>
      <p className="mt-2 text-[12px] text-ui-text-3">{t('chain.ing.ocr.timeNote')}</p>
      <div className="mt-3">
        <Button size="sm" onClick={onCancel} disabled={continuing} data-testid="ocr-cancel">
          {t('chain.ing.ocr.cancel')}
        </Button>
      </div>
    </div>
  )
}

export default function SourceStep({
  projectId,
  initialDocId = '',
  initialFile = null,
  initialJob = null,
  canUpload = true,
  onFileHandled,
  onOcrBody,
  onActivity,
  busy = false,
  onStarted,
  onOcr,
  canIngest = true,
  can,
  ruleSets = [],
  onRuleSetsReload,
  attributeDefs = NO_DEFS,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const fileRef = useRef(null)
  const [docs, setDocs] = useState([])
  const [useFile, setUseFile] = useState(false)
  const [linkedId, setLinkedId] = useState(null)
  const [targetDocs, setTargetDocs] = useState([])
  const [catalog, setCatalog] = useState(null) // null: bilinmiyor
  const { types: targetTypes, onDemand } = useMemo(() => newImportTargets(catalog), [catalog])
  const noNewType = catalog !== null && !onDemand && !targetTypes.length
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initialJob?.docId || initialDocId)
  const [pendingFile, setPendingFile] = useState(initialFile)
  const historyRequest = useRef(null)
  const [history, setHistory] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [targetsUnavailable, setTargetsUnavailable] = useState(false)
  const [targetLimit, setTargetLimit] = useState(null)
  const loadSeq = useRef(0)
  // A hub link opens the picker once. A resumed OCR job keeps its original destination.
  const [revision, setRevision] = useState(() =>
    initialJob
      ? Boolean(initialJob.body.previousDocumentId)
      : new URLSearchParams(window.location.search).get('revision') === '1',
  )
  const [previousId, setPreviousId] = useState(initialJob?.body.previousDocumentId || '')
  const [similarity, setSimilarity] = useState(String(initialJob?.body.similarityThreshold ?? ''))
  const previous = revision ? targetDocs.find((doc) => doc.id === previousId) : null
  const testRevision = isTestTarget(previous?.type)
  const testLabel = en ? 'Test revision' : 'Test Revizyonu'
  const revisionSuffix = (doc) => (isTestTarget(doc.type) ? ' · ' + testLabel : '')
  const threshold = previous && !testRevision ? revisionThreshold(similarity) : 0.6
  const targetChosen = useRef(Boolean(initialJob) || revision)
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadLevel, setUploadLevel] = useState(1)
  const [progress, setProgress] = useState(0)
  const [starting, setStarting] = useState(false)
  const [ruleSetId, setRuleSetId] = useState(initialJob?.body.ruleSetId || '')
  // 2.2: "Tablo sütunları" bölümünde seçilen eşlemeler (yoksa null) ve geçerlilik (metin sütunu seçili).
  const [tableMaps, setTableMaps] = useState(null)
  const [tablesOk, setTablesOk] = useState(true)
  const onTablesChange = useCallback((maps, ok) => {
    setTableMaps(maps)
    setTablesOk(ok)
  }, [])
  const panel = useRef(null)
  const [ocrJob, setOcrJob] = useState(initialJob) // { docId, fileName, view, errors, body }
  const continued = useRef('') // otomatik devam yalnız bir kez

  const active = uploading || starting || Boolean(ocrJob)
  useEffect(() => {
    onActivity?.(active)
    return () => onActivity?.(false)
  }, [active, onActivity])

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    try {
      const [d, s, ty] = await Promise.all([
        listDocuments(projectId),
        chain.listSpecDocuments(projectId).catch(() => null),
        Promise.resolve()
          .then(() => chain.listDocumentTypes(projectId))
          .catch(() => null),
      ])
      if (seq !== loadSeq.current) return
      setTargetsUnavailable(!s || !Array.isArray(ty?.types))
      setTargetLimit(s?.truncated ? s.data.length : null)
      setDocs(Array.isArray(d) ? d : d?.data || [])
      // Belge listesindeki tip eski olabilir. İçe alma ve yetki için güncel tipi kullan.
      const types = Array.isArray(ty?.types) ? ty.types : null
      const typeByKey = new Map((types || []).map((x) => [x.key, x]))
      setTargetDocs(
        (s?.data || [])
          .map((doc) => ({ ...doc, type: typeByKey.get(doc.typeKey || doc.type?.key) || doc.type }))
          .filter((doc) => acceptsIngestion(doc.type)),
      )
      setCatalog(types)
    } catch (e) {
      if (seq === loadSeq.current) {
        setDocs([])
        setError(importError(e, t))
      }
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [projectId, t])
  useEffect(() => {
    load()
  }, [load])

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr')
    return docs
      .filter((d) =>
        EXTS.includes(
          String(d.ext || extOf(d.fileName))
            .toLowerCase()
            .replace(/^(?!\.)/, '.'),
        ),
      )
      .filter((d) => !q || String(d.fileName).toLocaleLowerCase('tr').includes(q))
  }, [docs, query])

  const selected = docs.find(
    (d) =>
      d.id === selectedId &&
      EXTS.includes(
        String(d.ext || extOf(d.fileName))
          .toLowerCase()
          .replace(/^(?!\.)/, '.'),
      ),
  )
  useEffect(() => {
    if (!selected || !canIngest) return undefined
    let live = true
    setHistory(null)
    historyRequest.current = Promise.resolve()
      .then(() => chain.listIngestions(projectId, { sourceDocumentId: selected.id }))
      .then(({ data }) => {
        if (!live) return
        const rows = data.filter((p) => p.sourceDocumentId === selected.id)
        const result = {
          id: selected.id,
          draft: rows.some((p) => p.status === 'draft'),
          committed: rows.some((p) => p.status === 'committed'),
        }
        setHistory(result)
        return result
      })
      .catch(() => {
        if (live) setHistory({ id: selected.id, unavailable: true })
      })
    return () => {
      live = false
      historyRequest.current = null
    }
  }, [projectId, selected, canIngest])

  const possibleDuplicate = (file) =>
    docs.some((d) => d.fileName === file.name && Number(d.size ?? d.sizeBytes) === file.size)
  const clearFile = () => {
    setPendingFile(null)
    onFileHandled?.()
  }
  const doUpload = async (file) => {
    if (!canIngest || !canUpload || busy || active) return
    if (!file) return
    if (!EXTS.includes(extOf(file.name)))
      return setError(t('chain.ing.src.badType', { name: file.name }))
    if (!file.size) return setError(t('importUx.emptyFile'))
    if (file.size > MAX_SIZE) return setError(t('chain.ing.src.tooBig', { name: file.name }))
    setError('')
    setUploading(true)
    setProgress(0)
    try {
      const created = await uploadDocument(projectId, file, '', setProgress, uploadLevel)
      if (!created?.id) {
        setPendingFile(file)
        setError(t('importUx.uncertain'))
        return
      }
      clearFile()
      setQuery('')
      setSelectedId(created.id)
      await load()
    } catch (e) {
      setPendingFile(file)
      setError(importError(e, t, 'importUx.uncertain'))
    } finally {
      setUploading(false)
    }
  }

  const chooseFile = (files) => {
    if (!files?.length || !canIngest || !canUpload || busy || active) return
    if (files.length > 1) return setError(t('importUx.oneFile'))
    const file = files[0]
    setError('')
    setPendingFile(file)
  }

  const fileNameOf = (id) => docs.find((d) => d.id === id)?.fileName || ''

  // Carry the selected document's purpose through triage, never in the request body.
  const openDraft = useCallback(
    (draft) => {
      const doc = targetDocs.find((d) => d.id === draft.previousDocumentId)
      onStarted(doc ? { ...draft, previousDocumentIsTest: Boolean(isTestTarget(doc.type)) } : draft)
    },
    [onStarted, targetDocs],
  )

  const start = async (override) => {
    if (!canIngest || busy || starting || (!override && !canStart)) return
    setStarting(true)
    setError('')
    const body = override || { sourceDocumentId: selectedId }
    if (!override && previous) {
      body.previousDocumentId = previous.id
      if (threshold !== 0.6) body.similarityThreshold = threshold
    }
    if (!override && ruleSetId) body.ruleSetId = ruleSetId
    if (!override && tableMaps) body.tableMaps = tableMaps
    try {
      // Hızlı tıklamada geç gelen mükerrer kayıt uyarısı atlanmasın.
      if (!override && history?.id !== selectedId) {
        const request = historyRequest.current
        const recent = await request
        if (request !== historyRequest.current || recent?.draft || recent?.committed) return
      }
      const p = await chain.createIngestion(projectId, body)
      if (p?.code === 'OCR_IN_PROGRESS') {
        // Arka plan OCR: ilerleme bu adımda izlenir; bitince aynı çağrı tekrarlanır.
        continued.current = ''
        setOcrJob({
          docId: body.sourceDocumentId,
          fileName: fileNameOf(body.sourceDocumentId),
          view: p.ocr || { state: 'ocr_pending' },
          errors: 0,
          body,
        })
      } else {
        setOcrJob(null)
        if (p.status === 'ocr_required' || p.code === 'OCR_REQUIRED') {
          onOcrBody?.(body)
          onOcr(p)
        } else if (
          warningPages(p.summary?.ocr).size &&
          (!override || !warningPages(ocrJob?.view).size)
        ) {
          setOcrJob({
            docId: body.sourceDocumentId,
            fileName: p.sourceFileName || fileNameOf(body.sourceDocumentId),
            view: { ...p.summary.ocr, state: 'ocr_done' },
            proposal: p,
            body,
          })
        } else openDraft(p)
      }
    } catch (e) {
      if (e?.code && OCR_ERROR_CODES.includes(e.code)) {
        setOcrJob({
          docId: body.sourceDocumentId,
          fileName: fileNameOf(body.sourceDocumentId),
          view: { state: 'ocr_failed', error: { code: e.code, message: e.message } },
          errors: 0,
          body,
        })
      } else {
        const reason = importError(e, t, 'chain.ing.src.startFailed')
        setError(`${fileNameOf(body.sourceDocumentId)} · ${reason} ${t('importUx.retryHint')}`)
      }
    } finally {
      setStarting(false)
    }
  }

  // OCR işini yokla (pending/running); hata art arda OCR_MAX_POLL_ERRORS'u aşarsa bırak.
  const watchState = ocrJob?.view?.state
  useEffect(() => {
    if (error || watchState) panel.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error, watchState])
  useEffect(() => {
    if (starting || !ocrJob || (watchState !== 'ocr_pending' && watchState !== 'ocr_running'))
      return undefined
    let off = false
    const timer = setTimeout(async () => {
      try {
        const v = await ocrApi.view(projectId, ocrJob.docId)
        if (off) return
        const known = ['ocr_pending', 'ocr_running', 'ocr_failed', 'ocr_done'].includes(v?.state)
        const view = known ? v : { state: 'ocr_failed' }
        setOcrJob((j) => (j === ocrJob ? { ...j, view, errors: 0 } : j))
      } catch (e) {
        if (off) return
        setOcrJob((j) => {
          if (j !== ocrJob) return j
          const errors = (j.errors || 0) + 1
          return errors >= OCR_MAX_POLL_ERRORS
            ? {
                ...j,
                errors,
                view: { state: 'ocr_failed', error: { code: e?.code, message: e?.message } },
              }
            : { ...j, errors }
        })
      }
    }, OCR_POLL_MS)
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [ocrJob, starting, watchState, projectId])

  const startRef = useRef(start)
  startRef.current = start
  const continueAfterOcr = useCallback(() => {
    if (ocrJob?.proposal) openDraft(ocrJob.proposal)
    else startRef.current(ocrJob?.body)
  }, [ocrJob, openDraft])

  // Uyarı içeren OCR sonucu, aynı dosyanın saklı özeti olsa da açık karar gerektirir.
  const review = warningPages(ocrJob?.view).size > 0
  useEffect(() => {
    if (watchState !== 'ocr_done' || review || !ocrJob || starting || busy) return
    if (continued.current === ocrJob.docId) return
    continued.current = ocrJob.docId
    continueAfterOcr()
  }, [watchState, review, ocrJob, starting, busy, continueAfterOcr])

  const retryOcr = async () => {
    if (!ocrJob || starting || !canIngest) return
    setStarting(true)
    try {
      const v = await ocrApi.retry(projectId, ocrJob.docId)
      continued.current = ''
      setOcrJob((j) => (j ? { ...j, view: v, errors: 0 } : j))
    } catch (e) {
      setOcrJob((j) =>
        j
          ? { ...j, view: { state: 'ocr_failed', error: { code: e?.code, message: e?.message } } }
          : j,
      )
    } finally {
      setStarting(false)
    }
  }
  const cancelOcr = async () => {
    if (!ocrJob || starting || !canIngest) return
    setStarting(true)
    try {
      const v = await ocrApi.cancel(projectId, ocrJob.docId)
      setOcrJob((j) => (j ? { ...j, view: v } : j))
    } catch (e) {
      setError(importError(e, t))
    } finally {
      setStarting(false)
    }
  }

  // İkinci tur sahip kararı 9: birden çok müşteri belgesi serbesttir (şartname + ek isterler + standartlar).
  // Kullanıcı yeni belge ile mevcut belgenin revizyonu arasında serbestçe seçer; hiçbir seçenek kilitlenmez.
  // Müşteri tipi tek belgeye izin veren (eski) projede revizyon ÖNERİLİR ve sunucunun yeni belgeyi kayıt
  // adımında reddedeceği baştan söylenir (kural sunucudadır: DOCUMENT_TYPE_NOT_REPEATABLE).
  // Belgeye özel tip (şablonsuz belge) tek belgeliktir ama "projede tek müşteri belgesi" anlamına gelmez.
  const allTypesUsed = useMemo(() => {
    if (!targetTypes.length) return false
    const used = new Set(targetDocs.map((doc) => doc.typeKey || doc.type?.key))
    return targetTypes.every((type) => type.repeatable === false && used.has(type.key))
  }, [targetDocs, targetTypes])
  const suggestRevision =
    allTypesUsed ||
    (noNewType &&
      targetDocs.length === 1 &&
      targetDocs[0].type.repeatable === false &&
      !isDedicatedType(targetDocs[0].type))
  useEffect(() => {
    if (!suggestRevision || targetChosen.current) return
    setRevision(true)
    // Eksik veya çoklu listede hedefi kullanıcı seçer. Yenilemede başka belgeye geçme.
    if (targetLimit !== null || targetDocs.length !== 1) setPreviousId('')
    else setPreviousId((cur) => cur || targetDocs[0].id)
  }, [suggestRevision, targetDocs, targetLimit])

  // Yeniden tarama yalnız belgenin kayıtlı Word kaynağıyla yapılabilir.
  const canRescan =
    canIngest &&
    !loading &&
    !pendingFile &&
    selected &&
    previous &&
    !testRevision &&
    previous.sourceDocumentId === selected.id &&
    !previous.counts?.testItems &&
    String(selected.ext || extOf(selected.fileName)).toLowerCase() === '.docx'
  const onlyCustomer =
    targetDocs.length > 0 &&
    [...targetDocs.map((doc) => doc.type), ...targetTypes].every(
      (type) => type?.role === 'customer',
    )
  const hasTestTarget = targetDocs.some((doc) => isTestTarget(doc.type))
  const allowed = !can || (revision && !previous) || canAddToTarget(can, previous?.type)
  const canStart =
    canIngest &&
    !busy &&
    !active &&
    !loading &&
    !pendingFile &&
    selected &&
    tablesOk &&
    allowed &&
    (!can || catalog !== null) &&
    (revision || !noNewType) &&
    threshold !== null &&
    (!revision || Boolean(previous))

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4">
      <div ref={panel} className="space-y-2 empty:hidden">
        <ErrorBanner onDismiss={() => setError('')}>{error}</ErrorBanner>
        {ocrJob && (
          <OcrJobPanel
            job={ocrJob}
            continuing={starting}
            onRetry={retryOcr}
            onCancel={cancelOcr}
            onContinue={continueAfterOcr}
            onDismiss={() => setOcrJob(null)}
          />
        )}
      </div>
      {(targetsUnavailable || error) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ui-warn">
          {targetsUnavailable && t('importUx.targets')}
          <Button
            size="sm"
            disabled={loading || active || busy}
            onClick={() => {
              setError('')
              load()
            }}
          >
            {t('importUx.refresh')}
          </Button>
        </div>
      )}
      <fieldset disabled={!canIngest || busy || active} className="min-w-0 space-y-4">
        <section
          aria-labelledby="src-h"
          onDragOver={(e) => {
            e.preventDefault()
            if (!active && !busy && canUpload) setDragging(true)
          }}
          onDragLeave={(e) => {
            if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
              setDragging(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            chooseFile(e.dataTransfer.files)
          }}
          className={`rounded-lg border [overflow-wrap:anywhere] motion-safe:transition-colors ${dragging ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line bg-ui-surface'}`}
        >
          <header className="flex flex-wrap items-center gap-2 border-b border-ui-line px-3 py-2">
            <h2 id="src-h" className="text-[13px] font-bold text-ui-text">
              {t('chain.ing.src.title')}
            </h2>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('chain.ing.src.search')}
              aria-label={t('chain.ing.src.search')}
              className="ui-focus ml-auto h-8 w-56 max-w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
            />
            <input
              ref={fileRef}
              disabled={!canUpload}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              data-testid="src-file-input"
              aria-label={t('chain.ing.src.upload')}
              onChange={(e) => {
                chooseFile(e.target.files)
                e.target.value = ''
              }}
            />
            <label className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-ui-text-2">
              {t('chain.ing.src.uploadLevel')}
              <UploadClearanceSelect
                value={uploadLevel}
                onChange={setUploadLevel}
                disabled={uploading || !canUpload}
                testId="src-upload-clearance"
                className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              />
            </label>
            <Button
              size="sm"
              disabled={!canUpload}
              loading={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading
                ? `${t('chain.ing.src.uploading')} ${progress ? formatPercent(progress) : '…'}`
                : t('importUx.chooseFile')}
            </Button>
          </header>
          <div className="space-y-1 border-b border-ui-line px-3 py-2 text-xs text-ui-text-2">
            {!canUpload ? <p>{t('importUx.noUpload')}</p> : <p>{t('importUx.drop')}</p>}
            {pendingFile && (
              <div className="flex flex-wrap items-center gap-2">
                <strong className="break-all">
                  {pendingFile.name} · {sizeOf(pendingFile.size)}
                </strong>
                {possibleDuplicate(pendingFile) && (
                  <p className="basis-full text-ui-warn" role="status">
                    {t('importUx.similar')}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  data-testid="upload-pending"
                  disabled={loading || !canUpload}
                  onClick={() => doUpload(pendingFile)}
                >
                  {t('importUx.upload')}
                </Button>
                <Button size="sm" onClick={clearFile}>
                  {t('form.cancel')}
                </Button>
              </div>
            )}
          </div>
          <div
            role="radiogroup"
            aria-label={t('chain.ing.src.title')}
            className="max-h-[300px] overflow-auto"
          >
            {loading && <p className="p-3 text-[13px] text-ui-text-3">{t('chain.loading')}</p>}
            {!loading && shown.length === 0 && (
              <p className="p-4 text-center text-[13px] text-ui-text-3">
                {t('chain.ing.src.none')}
              </p>
            )}
            {shown.map((d) => {
              const on = !pendingFile && d.id === selectedId
              return (
                <label
                  key={d.id}
                  className={`flex cursor-pointer items-center gap-3 border-b border-ui-line px-3 py-1.5 text-[13px] last:border-b-0 ${
                    on ? 'bg-ui-accent-soft' : 'hover:bg-ui-surface-2'
                  }`}
                >
                  <input
                    type="radio"
                    name="src-doc"
                    checked={on}
                    onChange={() => {
                      clearFile()
                      setError('')
                      setSelectedId(d.id)
                    }}
                    className="h-3.5 w-3.5"
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold text-ui-text">
                    {d.fileName}
                  </span>
                  <Badge tone="neutral">
                    {String(d.ext || extOf(d.fileName))
                      .replace('.', '')
                      .toUpperCase()}
                  </Badge>
                  {IMAGE_EXTS.includes(String(d.ext || extOf(d.fileName)).toLowerCase()) && (
                    <Badge tone="info">{t('chain.ing.src.scan')}</Badge>
                  )}
                  <span className="w-16 text-right text-[12px] text-ui-text-3">
                    {sizeOf(d.size ?? d.sizeBytes)}
                  </span>
                  <span className="hidden w-32 text-right text-[12px] text-ui-text-3 sm:block">
                    {formatDateTime(d.createdAt)}
                  </span>
                </label>
              )
            })}
          </div>
          {selected && !pendingFile && (
            <div
              role="status"
              className="space-y-1 border-t border-ui-line p-3 text-xs text-ui-text-2"
            >
              <strong className="break-all">
                {selected.fileName} · {sizeOf(selected.size ?? selected.sizeBytes)}
              </strong>
              {spreadsheet(selected.fileName) && <p>{t('fileIntent.sheetHint')}</p>}
              {scanImage(selected.fileName) && <p>{t('fileIntent.imageHint')}</p>}
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || active}
                onClick={() => setUseFile(true)}
              >
                {t('fileIntent.use')}
              </button>
              {linkedId === selected.id && <p>{t('fileIntent.changed')}</p>}
              {useFile && (
                <FileIntentDialog
                  key={selected.id}
                  storedFile={selected}
                  onChanged={() => setLinkedId(selected.id)}
                  onClose={() => setUseFile(false)}
                />
              )}
              {history?.id === selected.id && (
                <div className="text-ui-warn">
                  {history.committed && <p>{t('importUx.imported')}</p>}
                  {history.draft && <p>{t('importUx.draft')}</p>}
                  {history.unavailable && <p>{t('importUx.historyError')}</p>}
                </div>
              )}
            </div>
          )}
          {!loading && !pendingFile && selectedId && !selected && (
            <p role="alert" className="p-3 text-xs text-ui-warn">
              {t('importUx.missing')}
            </p>
          )}
        </section>

        <section className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5">
          {targetLimit !== null && (
            <p role="status" className="mb-2 text-xs text-ui-warn">
              {t('tur2.list.truncated', { limit: targetLimit, lists: t('importUx.target') })}
            </p>
          )}
          {targetDocs.length > 0 && (
            <div
              role="status"
              data-testid="customer-docs-notice"
              className="mb-2 rounded-md bg-ui-info-bg px-3 py-2 text-[13px] text-ui-text"
            >
              <p className="font-semibold">
                {t(onlyCustomer ? 'chain.ing.src.multi.title' : 'fileIntent.targets', {
                  docs: targetDocs
                    .map(
                      (d) =>
                        `${d.code} — ${d.title}${d.versionLabel ? ` (${d.versionLabel})` : ''}${revisionSuffix(d)}`,
                    )
                    .join('; '),
                })}
              </p>
              <p className="mt-0.5 text-ui-text-2">
                {t(onlyCustomer ? 'chain.ing.src.multi.body' : 'fileIntent.targetHelp')}
              </p>
              {allTypesUsed && !revision && (
                <p className="mt-1 font-semibold text-ui-warn" data-testid="single-type-warning">
                  {t(onlyCustomer ? 'chain.ing.src.single.warn' : 'fileIntent.single')}
                </p>
              )}
            </div>
          )}
          <label className="flex items-center gap-2 text-[13px] font-semibold text-ui-text">
            <input
              type="checkbox"
              checked={revision}
              onChange={(e) => {
                targetChosen.current = true
                setRevision(e.target.checked)
              }}
              data-testid="revision-toggle"
            />
            {t('importUx.existing')}
          </label>
          {hasTestTarget && (
            <p className="ml-6 mt-1 text-xs text-ui-text-2" data-testid="test-revision-hint">
              {en
                ? 'For a test revision, check this box and select the existing test document (TAD).'
                : 'Test revizyonu için bu kutuyu işaretleyip mevcut Test Açıklama Dokümanını (TAD) seçin.'}
            </p>
          )}
          {!revision && noNewType ? (
            <p role="alert" className="ml-6 mt-1 text-xs text-ui-warn">
              {en
                ? 'No requirements type is available for a new document. Choose an existing document or enable imports for a requirements type.'
                : 'Yeni doküman için uygun gereksinim tipi yok. Mevcut bir doküman seçin veya bir gereksinim tipi için içe aktarımı açın.'}
            </p>
          ) : (
            <p className="ml-6 mt-0.5 text-[12px] text-ui-text-3">{t('importUx.destination')}</p>
          )}
          {revision && (
            <div className="ml-6 mt-2 max-w-md">
              <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="prev-doc">
                {t('importUx.target')}
              </label>
              <select
                id="prev-doc"
                value={previous?.id || ''}
                onChange={(e) => {
                  targetChosen.current = true
                  setPreviousId(e.target.value)
                }}
                data-testid="previous-select"
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              >
                <option value="">{t('chain.ing.src.previousPick')}</option>
                {targetDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.title} ({d.versionLabel || '—'}){revisionSuffix(d)}
                  </option>
                ))}
              </select>
              {testRevision && (
                <p className="mt-2 text-xs text-ui-text-2" data-testid="test-id-match-hint">
                  {en
                    ? 'Use a Word or Excel table with Test ID, Test Step and Expected Result columns. Only exact matches are updated. Unmatched tests are left out.'
                    : 'Word veya Excel tablosunda Test ID, Test Adımı ve Beklenen Sonuç sütunlarını kullanın. Yalnızca kodu tam eşleşen testler güncellenir. Eşleşmeyenler atlanır.'}
                </p>
              )}
              {previous && !testRevision && (
                <div className="mt-2 space-y-1 text-xs text-ui-text-2">
                  <label className="block font-semibold" htmlFor="source-similarity">
                    {t('tpl.commit.similarity')}
                  </label>
                  <input
                    id="source-similarity"
                    data-testid="source-similarity"
                    inputMode="decimal"
                    placeholder="0.6"
                    value={similarity}
                    aria-invalid={threshold === null}
                    aria-describedby="source-similarity-hint"
                    onChange={(e) => setSimilarity(e.target.value)}
                    className="ui-focus h-8 w-28 rounded-md border border-ui-field bg-ui-surface px-2 text-ui-text"
                  />
                  <p
                    id="source-similarity-hint"
                    className={threshold === null ? 'text-ui-err' : ''}
                  >
                    {t(
                      threshold === null
                        ? 'importUx.invalidThreshold'
                        : 'tpl.commit.similarityHint',
                    )}
                  </p>
                </div>
              )}
              {targetDocs.length === 0 && (
                <p className="mt-1 text-[12px] text-ui-warn">{t('fileIntent.noPrevious')}</p>
              )}
              {canRescan && (
                <ImageRescan projectId={projectId} fileId={selected.id} documentId={previous.id} />
              )}
            </div>
          )}
        </section>

        <TableColumnsPanel
          projectId={projectId}
          sourceDocumentId={selected?.id || ''}
          attributeDefs={attributeDefs}
          onChange={onTablesChange}
        />

        <CaptureRuleSelector
          projectId={projectId}
          value={ruleSetId}
          onChange={setRuleSetId}
          sourceDocumentId={selected?.id || ''}
          previousDocumentId={previous?.id || ''}
          previousRuleSetId={previous?.captureRuleSetId || ''}
          documents={docs}
          canEdit={canIngest}
          ruleSets={ruleSets}
          onReload={onRuleSetsReload}
        />
      </fieldset>
      {!loading && !allowed && (revision || !noNewType) && (
        <p role="alert" className="text-sm text-ui-err">
          {t('importUx.targetPermission')}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          variant="primary"
          size="lg"
          disabled={!canStart}
          loading={starting}
          onClick={() => start()}
          data-testid="start-ingestion"
        >
          {testRevision
            ? en
              ? 'Preview test revision'
              : 'Test Revizyonunu Önizle'
            : t(
                scanImage(selected?.fileName)
                  ? 'fileIntent.ocrPreview'
                  : spreadsheet(selected?.fileName)
                    ? 'fileIntent.extractPreview'
                    : 'chain.ing.src.start',
              )}
        </Button>
      </div>
    </div>
  )
}
