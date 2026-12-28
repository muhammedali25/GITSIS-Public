import { handedLevel, handedPurpose } from '../../../utils/importHandoff.js'
import { updateTargets } from '../../../utils/importPlacement.js'
import TadTableGuide, { columnSettings } from './TadTableGuide.jsx'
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
import { Badge, Button, EmptyState, SkeletonRows } from '../../ui/index.js'
import { IconDoc } from '../../common/Icons.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { listDocuments, uploadDocument } from '../../../services/dataService.js'
import * as chain from '../../../services/chainService.js'
import ImageRescan from './ImageRescan.jsx'
import WordImportChoice from './WordImportChoice.jsx'
import { importError } from './importError.js'
import { acceptsIngestion, isDedicatedType } from '../../../utils/docTypeFeatures.js'
import { isTestTarget, newImportTargets } from '../../importHub/importTargets.js'
import { ErrorBanner } from '../ChainUi.jsx'
import { requestRef } from '../chainUtils.js'
import { corruptText, isCorruptError, packageState } from '../../../utils/corruptFile.js'
import { formatDateTime } from '../../../utils/format.js'
import { libraryFile } from '../../../utils/libraryFile.js'
import CaptureRuleSelector from '../../capture/CaptureRuleSelector.jsx'
import UploadClearanceSelect from '../../common/UploadClearanceSelect.jsx'
import OcrWarnings, { warningPages } from './OcrWarnings.jsx'
import TableColumnsPanel from './TableColumnsPanel.jsx'
import WorkbookLossNotice from '../../importHub/WorkbookLossNotice.jsx'
import { formatPercent } from '../../../utils/percent.js'
import { getModel } from '../../../utils/dataModelStore.js'

export { isTestTarget, newImportTargets }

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

/** Yanıt hiç gelmediyse ya da sunucu hata verdiyse dosyanın kaydedilip kaydedilmediği bilinmez. */
const uploadUncertain = (e) => !e?.status || e.status >= 500 || e.status === 408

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
      className="max-w-2xl rounded-lg border border-ui-warn/50 bg-ui-warn-bg p-5 text-ui-text"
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
        <Button variant="soft" onClick={onBack} data-testid="ocr-other-file">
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
          <Button variant="soft" onClick={onRetry} loading={continuing} data-testid="ocr-job-retry">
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
            variant="soft"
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
  tad = false,
  initialDocId = '',
  initialFile = null,
  // Aktarma merkezinde ya da doküman menüsünde seçilen güncelleme hedefi.
  initialTargetId = '',
  initialJob = null,
  canUpload = true,
  onFileHandled,
  onOcrBody,
  onActivity,
  busy = false,
  onStarted,
  onOcr,
  canIngest = true,
  wordImport,
  can,
  ruleSets = [],
  onRuleSetsReload,
  attributeDefs = NO_DEFS,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const fileRef = useRef(null)
  const [docs, setDocs] = useState([])
  const [targetDocs, setTargetDocs] = useState([])
  const [usedTypes, setUsedTypes] = useState(() => new Set())
  const [catalog, setCatalog] = useState(null) // null: bilinmiyor
  const { types: targetTypes, onDemand } = useMemo(() => newImportTargets(catalog), [catalog])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initialJob?.docId || initialDocId)
  const [chosenSource, setChosenSource] = useState(null)
  const [pendingFile, setPendingFile] = useState(initialFile)
  const selectedPurpose = pendingFile
    ? handedPurpose(pendingFile)
    : chosenSource?.id === selectedId
      ? chosenSource?.purpose
      : null
  const [sgdSource, setSgdSource] = useState(null)
  const sgd = !tad && Boolean(selectedId) && sgdSource === selectedId
  const noNewType =
    !selectedPurpose && !tad && !sgd && catalog !== null && !onDemand && !targetTypes.length
  const historyRequest = useRef(null)
  const [history, setHistory] = useState(null)
  const [repeatConfirmed, setRepeatConfirmed] = useState(false)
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
  const [previousId, setPreviousId] = useState(
    initialJob?.body.previousDocumentId || (initialJob ? '' : initialTargetId),
  )
  const [similarity, setSimilarity] = useState(String(initialJob?.body.similarityThreshold ?? ''))
  const picked = revision ? targetDocs.find((doc) => doc.id === previousId) : null
  const previous = picked && !picked.reason ? picked : null
  const testRevision = isTestTarget(previous?.type)
  const testLabel = en ? 'Test revision' : 'Test Revizyonu'
  const revisionSuffix = (doc) => (isTestTarget(doc.type) ? ' · ' + testLabel : '')
  const threshold = previous && !testRevision ? revisionThreshold(similarity) : 0.6
  const targetChosen = useRef(Boolean(initialJob) || revision || tad)
  const [{ text: error, ref: errorRef }, setProblem] = useState({ text: '' })
  const setError = useCallback((text, ref = '') => setProblem({ text, ref }), [])
  const [uploading, setUploading] = useState(false)
  const [uploadLevel, setUploadLevel] = useState(() => handedLevel(initialFile) ?? 1)
  // Yükleme bitince içerik almayı aynı tıklamayla sürdürür: { id, maps }.
  const [queued, setQueued] = useState(null)
  const [advanced, setAdvanced] = useState(false)
  const [progress, setProgress] = useState(0)
  const [starting, setStarting] = useState(false)
  const [ruleSetId, setRuleSetId] = useState(initialJob?.body.ruleSetId || '')
  // 2.2: "Tablo sütunları" bölümünde seçilen eşlemeler (yoksa null) ve geçerlilik (metin sütunu seçili).
  const [tableMaps, setTableMaps] = useState(null)
  const [tadColumns, setTadColumns] = useState({})
  const tadMapping = columnSettings(tadColumns)
  const keepColumns = useRef(false)
  useEffect(() => {
    // Dosya yüklenmeden seçilen sütunlar yüklenen dosya için de geçerlidir.
    if (keepColumns.current) {
      keepColumns.current = false
      return
    }
    setTadColumns({})
  }, [selectedId, tad, revision])
  useEffect(() => {
    setRepeatConfirmed(false)
  }, [projectId, selectedId, tad, revision, previousId, history])
  const [tablesOk, setTablesOk] = useState(true)
  const [workbook, setWorkbook] = useState(null)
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
      const rows = (s?.data || []).map((doc) => ({
        ...doc,
        type: typeByKey.get(doc.typeKey || doc.type?.key) || doc.type,
      }))
      setUsedTypes(new Set(rows.map((doc) => doc.typeKey || doc.type?.key)))
      setTargetDocs(updateTargets(rows))
      setCatalog(types)
    } catch (e) {
      if (seq === loadSeq.current) {
        setDocs([])
        setError(importError({ code: e?.code }, t), requestRef(e))
      }
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [projectId, t, setError])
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
      .filter(
        (d) =>
          !q ||
          [libraryFile(d, t).fileName, d.fileName].some((name) =>
            String(name).toLocaleLowerCase('tr').includes(q),
          ),
      )
  }, [docs, query, t])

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
        const rows = data.filter(
          (p) =>
            (!p.projectId || p.projectId === projectId) &&
            p.sourceDocumentId === selected.id &&
            !p.summary?.undoneAt,
        )
        const result = {
          id: selected.id,
          projectId,
          rows,
          draft: rows.some((p) => p.status === 'draft'),
          committed: rows.some((p) => p.status === 'committed'),
        }
        setHistory(result)
        return result
      })
      .catch(() => {
        if (live) setHistory({ id: selected.id, projectId, unavailable: true })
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
  const refuse = (file) => {
    clearFile()
    setError(corruptText(t, file.name))
  }
  // Seçilen ya da devralınan dosya açılamıyorsa yükleme düğmesi beklenmeden bırakılır.
  const refuseRef = useRef(refuse)
  refuseRef.current = refuse
  useEffect(() => {
    if (!pendingFile) return undefined
    let live = true
    packageState(pendingFile).then((state) => {
      if (live && state === 'corrupt') refuseRef.current(pendingFile)
    })
    return () => {
      live = false
    }
  }, [pendingFile])
  // Yüklemede istenen tablo algılaması panelde yeniden istenmez, aynı yanıt bir kez kullanılır.
  const detected = useRef(null)
  const detectTables = useCallback((pid, id) => {
    const ready = detected.current
    detected.current = null
    return ready?.id === id ? ready.found : chain.detectTables(pid, id)
  }, [])
  // Kaynaktaki tabloların sütun önerisi panelde hazırlanır. Öneri varsa başlatma onu bekler.
  const suggestsColumns = async (id) => {
    if (tad) return false
    try {
      const request = chain.detectTables(projectId, id)
      detected.current = { id, found: request }
      const found = await request
      return !found?.sgd && (found?.tables || []).some((group) => group.suggested)
    } catch {
      return false
    }
  }
  const doUpload = async (file) => {
    if (!canSend || !file) return
    if (!EXTS.includes(extOf(file.name)))
      return setError(t('chain.ing.src.badType', { name: file.name }))
    if (!file.size) return setError(t('importUx.emptyFile'))
    if (file.size > MAX_SIZE) return setError(t('chain.ing.src.tooBig', { name: file.name }))
    setError('')
    setUploading(true)
    setProgress(0)
    try {
      if ((await packageState(file)) === 'corrupt') {
        refuse(file)
        return
      }
      const created = await uploadDocument(projectId, file, '', setProgress, uploadLevel)
      if (!created?.id) {
        setPendingFile(file)
        setError(t('importUx.uncertain'))
        return
      }
      clearFile()
      setQuery('')
      setChosenSource({ id: created.id, purpose: handedPurpose(file) })
      keepColumns.current = tad && created.id !== selectedId
      setSelectedId(created.id)
      const [maps] = await Promise.all([suggestsColumns(created.id), load()])
      setQueued({ id: created.id, maps })
    } catch (e) {
      setPendingFile(file)
      setError(
        isCorruptError(e)
          ? corruptText(t, file.name)
          : importError(
              { code: e?.code },
              t,
              uploadUncertain(e) ? 'importUx.uncertain' : 'importUx.readError',
            ),
        requestRef(e),
      )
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

  // Yalnız ekranda yazan ad. Eşleştirme ve sunucuya giden değer kayıttaki ad ile kimliktir.
  const fileNameOf = (id) => {
    const doc = docs.find((d) => d.id === id)
    return doc ? libraryFile(doc, t).fileName : ''
  }

  // Carry the selected document's purpose through triage, never in the request body.
  const openDraft = useCallback(
    (draft) => {
      const doc = targetDocs.find((d) => d.id === draft.previousDocumentId)
      const choice =
        !draft.previousDocumentId && draft.sourceDocumentId === selectedId && selectedPurpose
      if (choice) onStarted(draft, choice)
      else
        onStarted(
          doc ? { ...draft, previousDocumentIsTest: Boolean(isTestTarget(doc.type)) } : draft,
        )
    },
    [onStarted, targetDocs, selectedId, selectedPurpose],
  )

  const recent = history?.projectId === projectId && history.id === selectedId ? history : null
  const wordSource = /\.docx$/i.test(selected?.fileName || '')
  const sameDraft = (p) =>
    p.status === 'draft' &&
    p.sourceDocumentId === selectedId &&
    (revision
      ? previous &&
        p.previousDocumentId === previous.id &&
        Boolean(p.summary?.testRevision) === Boolean(testRevision)
      : !p.previousDocumentId && Boolean(p.summary?.testImport) === tad)
  const draft = wordSource && recent?.rows?.find((p) => p.id && sameDraft(p))
  const repeat = wordSource && (draft || (!revision && recent?.committed))
  const priorTarget =
    !revision &&
    wordSource &&
    recent?.rows
      ?.filter((p) => p.status === 'committed')
      .map((p) =>
        targetDocs.find(
          (d) => d.id === p.targetDocumentId && Boolean(isTestTarget(d.type)) === tad,
        ),
      )
      .find(Boolean)

  async function resumeDraft() {
    if (!draft || !canIngest || busy || active || loading) return
    const request = historyRequest.current
    setStarting(true)
    setError('')
    try {
      const current = await chain.getIngestion(projectId, draft.id)
      if (request !== historyRequest.current) return
      if (current.projectId !== projectId || current.id !== draft.id || !sameDraft(current)) {
        setError(t('importUx.historyError'))
        return
      }
      openDraft(current)
    } catch (e) {
      if (request === historyRequest.current)
        setError(importError({ code: e?.code }, t), requestRef(e))
    } finally {
      setStarting(false)
    }
  }

  const start = async (override) => {
    if (!canIngest || busy || starting || (!override && !canStart)) return
    setStarting(true)
    setError('')
    const body = override || { sourceDocumentId: selectedId }
    if (!override && tad && !revision) body.testImport = true
    if (!override && previous) {
      body.previousDocumentId = previous.id
      if (threshold !== 0.6) body.similarityThreshold = threshold
    }
    if (!override && !tad && ruleSetId) body.ruleSetId = ruleSetId
    if (!override && !tad && tableMaps) body.tableMaps = tableMaps
    if (!override && tad && tadMapping.maps) body.tableMaps = tadMapping.maps
    try {
      // Hızlı tıklamada geç gelen mükerrer kayıt uyarısı atlanmasın.
      if (!override && !recent) {
        const request = historyRequest.current
        const result = await request
        if (request !== historyRequest.current || result?.draft || result?.committed) return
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
            fileName: fileNameOf(body.sourceDocumentId) || p.sourceFileName,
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
        const name = fileNameOf(body.sourceDocumentId)
        const reason = importError({ code: e?.code }, t, 'chain.ing.src.startFailed')
        setError(
          isCorruptError(e)
            ? corruptText(t, name)
            : `${name} · ${reason} ${t('importUx.retryHint')}`,
          requestRef(e),
        )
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
      setError(importError({ code: e?.code }, t), requestRef(e))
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
    return targetTypes.every((type) => type.repeatable === false && usedTypes.has(type.key))
  }, [usedTypes, targetTypes])
  // Dosyadan alınmış dokümanlar. Güncelleme listesinde ayrıca genel dokümanlar da durur.
  const imported = useMemo(
    () => targetDocs.filter((doc) => acceptsIngestion(doc.type)),
    [targetDocs],
  )
  const suggestRevision =
    allTypesUsed ||
    (noNewType &&
      imported.length === 1 &&
      imported[0].type.repeatable === false &&
      !isDedicatedType(imported[0].type))
  useEffect(() => {
    if (targetChosen.current) return
    if (sgd || selectedPurpose) {
      setRevision(false)
      return
    }
    if (!suggestRevision) return
    setRevision(true)
    // Eksik veya çoklu listede hedefi kullanıcı seçer. Yenilemede başka belgeye geçme.
    if (targetLimit !== null || imported.length !== 1) setPreviousId('')
    else setPreviousId((cur) => cur || imported[0].id)
  }, [suggestRevision, imported, targetLimit, sgd, selectedPurpose])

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
    imported.length > 0 &&
    [...imported.map((doc) => doc.type), ...targetTypes].every((type) => type?.role === 'customer')
  const hasTestTarget = targetDocs.some((doc) => isTestTarget(doc.type))
  const allowed =
    !can ||
    (revision && !previous) ||
    canAddToTarget(can, tad ? { role: 'test-description' } : previous?.type)
  const ready =
    canIngest &&
    !busy &&
    !active &&
    !loading &&
    (!tad || !tadMapping.conflict) &&
    allowed &&
    (!can || catalog !== null) &&
    (revision || !noNewType) &&
    threshold !== null &&
    (!revision || Boolean(previous))
  const fits = (name) => !tad || (revision ? testRevision : /\.(docx|xlsx)$/i.test(name))
  const canSend = ready && canUpload && pendingFile && fits(pendingFile.name)
  const canStart =
    ready &&
    (!repeat || repeatConfirmed) &&
    !pendingFile &&
    selected &&
    (tad || tablesOk) &&
    fits(selected.fileName)
  // Aktarma merkezinde her şey seçildiyse dosya bir kez kendiliğinden yüklenir. Bir koşul tutmazsa
  // adım açık kalır, nedeni ekranda yazar.
  const uploadRef = useRef(doUpload)
  uploadRef.current = doUpload
  const handed = useRef(false)
  useEffect(() => {
    if (handed.current || loading || !initialFile || handedLevel(initialFile) == null) return
    handed.current = true
    if (pendingFile === initialFile && !possibleDuplicate(initialFile))
      uploadRef.current(initialFile)
  })
  useEffect(() => {
    if (!queued || active || loading || pendingFile) return
    if (queued.id === selectedId && queued.maps && tablesOk && !tableMaps) return
    setQueued(null)
    if (queued.id === selectedId && canStart) startRef.current()
  }, [queued, active, loading, pendingFile, selectedId, tablesOk, tableMaps, canStart])
  const offerWord =
    wordImport &&
    !tad &&
    !revision &&
    (!sgd || pendingFile) &&
    canUpload &&
    canIngest &&
    !active &&
    !busy
  const wordChoice = offerWord && (
    <WordImportChoice
      wordImport={wordImport}
      file={pendingFile}
      uploadLevel={uploadLevel}
      source={pendingFile ? null : selected}
      disabled={loading}
    />
  )

  return (
    <div className="flex flex-col gap-3">
      <div ref={panel} className="space-y-2 empty:hidden">
        <ErrorBanner details={errorRef} onDismiss={() => setError('')}>
          {error}
        </ErrorBanner>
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
      <fieldset disabled={!canIngest || busy || active} className="min-w-0 space-y-3">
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
          className={`overflow-hidden rounded-xl border [overflow-wrap:anywhere] motion-safe:transition-colors ${dragging ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line bg-ui-surface'}`}
        >
          <header className="flex min-h-11 flex-wrap items-center gap-2 border-b border-ui-line px-4 py-1.5">
            <h2 id="src-h" className="text-sm font-bold text-ui-text">
              {t('chain.ing.src.title')}
            </h2>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('chain.ing.src.search')}
              aria-label={t('chain.ing.src.search')}
              className="ui-focus ml-auto h-8 w-56 max-w-full rounded-md border border-ui-field bg-ui-surface px-3 text-[13px] text-ui-text max-sm:w-full"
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
            <Button disabled={!canUpload} onClick={() => fileRef.current?.click()}>
              {t('importUx.chooseFile')}
            </Button>
          </header>
          <div className="space-y-1 border-b border-ui-line px-4 py-3 text-[13px] text-ui-text-2">
            {!canUpload ? <p>{t('importUx.noUpload')}</p> : <p>{t('importUx.drop')}</p>}
            {offerWord && !pendingFile && !selected && (
              <p>
                {en
                  ? 'For Word (.docx), you can extract requirements or keep the original file as a free-form document.'
                  : 'Word (.docx) dosyasından gereksinimleri ayıklayabilir veya özgün dosyayı serbest doküman olarak saklayabilirsiniz.'}
              </p>
            )}
            {pendingFile && (
              <div className="flex flex-wrap items-center gap-2" data-testid="src-pending">
                <strong className="break-all">
                  {pendingFile.name} · {sizeOf(pendingFile.size)}
                </strong>
                <label className="flex min-w-0 flex-wrap items-center gap-1.5 font-semibold">
                  {t('chain.ing.src.uploadLevel')}
                  <UploadClearanceSelect
                    value={uploadLevel}
                    onChange={setUploadLevel}
                    disabled={uploading || !canUpload}
                    testId="src-upload-clearance"
                    className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
                  />
                </label>
                <button
                  type="button"
                  className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
                  onClick={clearFile}
                >
                  {t('form.cancel')}
                </button>
                {possibleDuplicate(pendingFile) && (
                  <p className="basis-full text-ui-warn" role="status">
                    {t('importUx.similar')}
                  </p>
                )}
              </div>
            )}
          </div>
          {pendingFile && wordChoice}
          <div
            role="radiogroup"
            aria-label={t('chain.ing.src.title')}
            className="max-h-[300px] overflow-auto"
          >
            {loading && <SkeletonRows rows={3} label={t('chain.loading')} />}
            {!loading && !pendingFile && shown.length === 0 && (
              <EmptyState icon={<IconDoc size={32} />} title={t('chain.ing.src.none')} />
            )}
            {shown.map((d) => {
              const on = !pendingFile && d.id === selectedId
              return (
                <label
                  key={d.id}
                  className={`flex cursor-pointer min-h-11 items-center gap-3 border-b border-ui-line px-4 py-1.5 text-[13px] last:border-b-0 ${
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
                    className="h-4 w-4"
                  />
                  <span className="min-w-0 flex-1 truncate font-semibold text-ui-text">
                    {libraryFile(d, t).fileName}
                  </span>
                  <Badge tone="neutral">
                    {String(d.ext || extOf(d.fileName))
                      .replace('.', '')
                      .toUpperCase()}
                  </Badge>
                  {IMAGE_EXTS.includes(String(d.ext || extOf(d.fileName)).toLowerCase()) && (
                    <Badge tone="info">{t('chain.ing.src.scan')}</Badge>
                  )}
                  <span className="w-16 text-right text-[13px] tabular-nums text-ui-text-2">
                    {sizeOf(d.size ?? d.sizeBytes)}
                  </span>
                  <span className="hidden w-32 text-right text-[13px] tabular-nums text-ui-text-2 sm:block">
                    {formatDateTime(d.createdAt)}
                  </span>
                </label>
              )
            })}
          </div>
          {selected && !pendingFile && (
            <div
              role="status"
              className="space-y-1 border-t border-ui-line px-4 py-3 text-[13px] text-ui-text-2"
            >
              <strong className="break-all">
                {fileNameOf(selected.id)} · {sizeOf(selected.size ?? selected.sizeBytes)}
              </strong>
              {/\.xlsx$/i.test(selected.fileName) ? (
                <WorkbookLossNotice
                  en={en}
                  preview
                  structure={
                    !tad &&
                    workbook?.projectId === projectId &&
                    workbook?.sourceDocumentId === selected.id
                      ? workbook.structure
                      : undefined
                  }
                />
              ) : (
                spreadsheet(selected.fileName) && <p>{t('fileIntent.sheetHint')}</p>
              )}
              {scanImage(selected.fileName) && <p>{t('fileIntent.imageHint')}</p>}

              {recent && (
                <div className="text-ui-warn">
                  {recent.committed && <p>{t('importUx.imported')}</p>}
                  {recent.draft && <p>{t('importUx.draft')}</p>}
                  {recent.unavailable && <p>{t('importUx.historyError')}</p>}
                </div>
              )}
            </div>
          )}
          {!pendingFile && repeat && (
            <div className="space-y-2 border-t border-ui-line px-4 py-3 text-[13px]">
              <div className="flex flex-wrap gap-2">
                {draft && (
                  <Button size="sm" type="button" onClick={resumeDraft} disabled={loading}>
                    {en ? 'Resume existing draft' : 'Mevcut taslağa dön'}
                  </Button>
                )}
                {priorTarget && (
                  <Button
                    size="sm"
                    type="button"
                    onClick={() => {
                      targetChosen.current = true
                      setPreviousId(priorTarget.id)
                      setRevision(true)
                    }}
                  >
                    {en ? 'Compare with' : 'Revizyon için karşılaştır'} {priorTarget.code}
                  </Button>
                )}
              </div>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={repeatConfirmed}
                  onChange={(e) => setRepeatConfirmed(e.target.checked)}
                />
                {en
                  ? 'Start a separate draft from this Word file.'
                  : 'Bu Word dosyasından ayrı bir taslak başlatmak istiyorum.'}
              </label>
            </div>
          )}
          {!pendingFile && wordChoice}
          {!loading && !pendingFile && selectedId && !selected && (
            <p role="alert" className="px-4 py-3 text-[13px] text-ui-warn">
              {t('importUx.missing')}
            </p>
          )}
        </section>

        <section className="card p-4">
          {targetLimit !== null && (
            <p role="status" className="mb-2 text-xs text-ui-warn">
              {t('tur2.list.truncated', { limit: targetLimit, lists: t('importUx.target') })}
            </p>
          )}
          {tad && (
            <div className="mb-2 text-sm">
              <h3 className="font-bold">
                {en ? 'Test Description · TDK 21' : 'Test Açıklama Dokümanı · TDK 21'}
              </h3>
              {!revision && (
                <p>
                  {en
                    ? 'Choose Word (.docx) or Excel (.xlsx). A new draft will be created after preview.'
                    : 'Word (.docx) veya Excel (.xlsx) seçin. Önizlemeden sonra yeni bir TAD taslağı oluşturulacak.'}
                </p>
              )}
              <TadTableGuide en={en} values={tadColumns} onChange={setTadColumns} />
              {!revision && selected && !/\.(docx|xlsx)$/i.test(selected.fileName) && (
                <p className="text-ui-warn">
                  {en ? 'Choose a DOCX or XLSX file.' : 'DOCX veya XLSX dosyası seçin.'}
                </p>
              )}
            </div>
          )}
          {!tad && imported.length > 0 && (
            <div
              role="status"
              data-testid="customer-docs-notice"
              className="mb-2 text-[13px] text-ui-text-2"
            >
              {/* Uzun liste seçme kutusunda zaten var, burada yinelenmez. */}
              {imported.length <= 3 && (
                <p className="font-semibold">
                  {t(onlyCustomer ? 'chain.ing.src.multi.title' : 'fileIntent.targets', {
                    docs: imported
                      .map(
                        (d) =>
                          `${d.code} — ${d.title}${d.versionLabel ? ` (${d.versionLabel})` : ''}${revisionSuffix(d)}`,
                      )
                      .join('; '),
                  })}
                </p>
              )}
              <p className="mt-1">
                {t(onlyCustomer ? 'chain.ing.src.multi.body' : 'fileIntent.targetHelp')}
              </p>
              {allTypesUsed && !revision && !sgd && (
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
            {tad
              ? en
                ? 'Update an Existing Test Description (TAD)'
                : 'Var Olan Test Açıklama Dokümanını (TAD) Güncelle'
              : t('importUx.existing')}
          </label>
          {!tad && hasTestTarget && (
            <p className="ml-6 mt-1 text-[13px] text-ui-text-2" data-testid="test-revision-hint">
              {en
                ? 'For a test revision, check this box and select the existing test document (TAD).'
                : 'Test revizyonu için bu kutuyu işaretleyip mevcut Test Açıklama Dokümanını (TAD) seçin.'}
            </p>
          )}
          {!revision && noNewType ? (
            <p role="alert" className="ml-6 mt-1 text-xs text-ui-warn">
              {en
                ? 'No requirements type is available for a new document. Choose an existing document or enable imports for a requirements type.'
                : 'Yeni doküman için uygun gereksinim türü yok. Mevcut bir doküman seçin veya bir gereksinim türü için içe aktarımı açın.'}
            </p>
          ) : (
            !tad && (
              <p className="ml-6 mt-1 text-[13px] text-ui-text-2">{t('importUx.destination')}</p>
            )
          )}
          {revision && (
            <div className="ml-6 mt-2 max-w-md">
              {tad && !targetsUnavailable && !targetDocs.some((d) => isTestTarget(d.type)) && (
                <p role="status" className="text-xs text-ui-warn">
                  {en
                    ? 'No matching test document. Uncheck revision to create a new draft.'
                    : 'Aktarıma uygun test dokümanı bulunamadı. Yeni taslak için revizyon seçimini kaldırın.'}
                </p>
              )}
              <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="prev-doc">
                {t('importUx.target')}
              </label>
              <select
                id="prev-doc"
                value={picked?.id || ''}
                aria-describedby={picked?.reason ? 'prev-doc-reason' : undefined}
                onChange={(e) => {
                  targetChosen.current = true
                  setPreviousId(e.target.value)
                }}
                data-testid="previous-select"
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
              >
                <option value="">{t('chain.ing.src.previousPick')}</option>
                {targetDocs
                  .filter((d) => !tad || isTestTarget(d.type))
                  .map((d) => (
                    <option key={d.id} value={d.id} disabled={Boolean(d.reason)}>
                      {d.code} — {d.title} ({d.versionLabel || '—'}){revisionSuffix(d)}
                      {d.reason ? ` · ${t(`hub.update.why.${d.reason}`)}` : ''}
                    </option>
                  ))}
              </select>
              {picked?.reason && (
                <p
                  id="prev-doc-reason"
                  role="alert"
                  data-testid="previous-closed"
                  className="mt-1 text-xs text-ui-warn"
                >
                  {t(`hub.update.only.${picked.reason}`)}
                </p>
              )}
              {testRevision && (
                <p className="mt-2 text-xs text-ui-text-2" data-testid="test-id-match-hint">
                  {en
                    ? 'Word test codes may appear in the heading, appendix or table. Only exact matches are updated. Excel tables with test IDs are supported.'
                    : 'Word dosyasında test kodu başlıkta, ekte veya tabloda olabilir. Excel için Test ID sütununu kullanın. Yalnızca kodu tam eşleşen testler güncellenir.'}
                </p>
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

        {!tad && (
          <details
            data-testid="source-advanced"
            open={advanced || !tablesOk || threshold === null}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
            className="card"
          >
            <summary className="ui-focus cursor-pointer rounded-xl px-4 py-3 text-[13px] font-semibold text-ui-text">
              {t('ing.advanced')}
            </summary>
            <div className="space-y-4 border-t border-ui-line p-4">
              {previous && !testRevision && (
                <div className="space-y-1 text-xs text-ui-text-2">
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
              <TableColumnsPanel
                ruleSetId={ruleSetId || previous?.captureRuleSetId}
                onSgd={setSgdSource}
                onWorkbook={setWorkbook}
                detect={detectTables}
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
            </div>
          </details>
        )}
      </fieldset>
      {!loading && !allowed && (revision || !noNewType) && (
        <p role="alert" className="text-sm text-ui-err">
          {t('importUx.targetPermission')}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          variant="soft"
          disabled={!(pendingFile ? canSend : canStart)}
          loading={starting || uploading || Boolean(queued)}
          onClick={() => (pendingFile ? doUpload(pendingFile) : start())}
          data-testid="start-ingestion"
        >
          {uploading
            ? `${t('chain.ing.src.uploading')} ${progress ? formatPercent(progress) : '…'}`
            : tad && !revision
              ? en
                ? 'Preview tests'
                : 'Testleri önizle'
              : testRevision
                ? en
                  ? 'Preview test revision'
                  : 'Test revizyonunu önizle'
                : t(
                    scanImage(pendingFile?.name ?? selected?.fileName)
                      ? 'fileIntent.ocrPreview'
                      : 'chain.ing.src.start',
                  )}
        </Button>
      </div>
    </div>
  )
}
