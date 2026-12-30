// ============================================================================
//  IngestionPage.jsx — "Müşteri isterlerini çıkar" sihirbazı (sayfa anahtarı: ingestion).
//  1 Kaynak -> 2 Ayıklama -> 3 Kesinleştir -> 4 Sonuç. Taslaklar ve geçmiş altta listelenir.
//  Sonuç adımı belgeyi açar ya da belgenin Tablosuna (`spec-document?doc=…&view=table`) geçer.
//  Sözleşme: 06 §7. Yetki: ingest_document.
// ============================================================================
import { useAppOptional } from '../../context/AppContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { warningPages } from '../../components/chain/ingestion/OcrWarnings.jsx'
import { invalidateDocumentScope } from '../../hooks/useDocumentScope.js'
import { useCallback, useEffect, useState } from 'react'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import ImportFlowBar from '../../components/importHub/ImportFlowBar.jsx'
import { canImportOfficeFile } from '../../components/importHub/OfficeImportDialog.jsx'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { EmptyState } from '../../components/ui/index.js'
import {
  IconUpload,
  IconList,
  IconEye,
  IconCheckCircle,
  IconCheck,
} from '../../components/common/Icons.jsx'
import '../../styles/interactionDetails.css'
import * as chain from '../../services/chainService.js'
import { listRuleSets } from '../../services/templateService.js'
import PageBar from '../../components/common/PageBar.jsx'
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { ErrorBanner } from '../../components/chain/ChainUi.jsx'
import { importError } from '../../components/chain/ingestion/importError.js'
import { requestRef, specLink } from '../../components/chain/chainUtils.js'
import { documentTableSearch } from '../../utils/matrixUrl.js'
import { projectPath } from '../../utils/routes.js'
import SourceStep, {
  canAddToTarget,
  OcrRequired,
  revisionThreshold,
} from '../../components/chain/ingestion/SourceStep.jsx'
import { acceptsIngestion, isDedicatedType } from '../../utils/docTypeFeatures.js'
import { REQ_COMPONENT_KEYS, TEST_COMPONENT_KEYS } from '../../utils/permissions.js'
import TriageStep from '../../components/chain/ingestion/TriageStep.jsx'
import CommitStep from '../../components/chain/ingestion/CommitStep.jsx'
import ResultStep from '../../components/chain/ingestion/ResultStep.jsx'
import IngestionList from '../../components/chain/ingestion/IngestionList.jsx'

const STEPS = ['source', 'triage', 'commit', 'result']
const stepIcons = [IconUpload, IconList, IconEye, IconCheckCircle]

/**
 * Sonuç adımından gidilen yer: kesinleşen belge (Yaz kipi) ya da aynı belgenin Tablosu. Müşteri
 * belgesinin Tablosu uyum sütunlarıyla açılır (belge tipinin `tableView` görünümü; ayrı uyum sayfası yok).
 */
export function resultHref(projectId, where, res) {
  if (where === 'spec') return specLink(projectId, res?.documentId)
  if (where === 'table' && res?.documentId)
    return `${projectPath(projectId, 'spec-document')}?${documentTableSearch(res.documentId)}`
  if (where === 'map') return projectPath(projectId, 'spec-documents')
  if (where === 'links') return projectPath(projectId, 'link-workbench')
  return null
}

const PAGE = `flex min-h-0 flex-1 flex-col gap-3 ${FILL_PAGE}`

function Stepper({ step, t }) {
  const idx = STEPS.indexOf(step)
  return (
    <ol
      aria-label={t('chain.ing.steps')}
      className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] max-sm:order-last max-sm:basis-full"
    >
      {STEPS.map((s, i) => {
        const Icon = i < idx ? IconCheck : stepIcons[i]
        return (
          <li
            key={s}
            title={t(`chain.ing.step.${s}`)}
            aria-current={i === idx ? 'step' : undefined}
            className={`relative flex items-center gap-1.5 ${i === idx ? 'font-bold text-ui-text' : 'text-ui-text-3'}`}
          >
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full text-xs font-semibold ${
                i < idx
                  ? 'bg-ui-ok text-ui-bg'
                  : i === idx
                    ? 'bg-ui-accent text-ui-accent-fg'
                    : 'bg-ui-surface-3 text-ui-text-2'
              }`}
            >
              <span
                key={i === idx ? 'active' : 'idle'}
                className="gx-import-step"
                aria-hidden="true"
              >
                {i <= idx ? <Icon size={14} /> : i + 1}
              </span>
            </span>
            {/* Dar ekranda adımlar tek satıra sığsın diye yalnız bulunulan adımın adı görünür. */}
            <span className={i === idx ? '' : 'max-sm:sr-only'}>{t(`chain.ing.step.${s}`)}</span>
            {i < STEPS.length - 1 && (
              <span
                aria-hidden="true"
                className="gx-import-line mx-1 h-px w-6 bg-ui-line"
                data-done={i < idx}
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}

export default function IngestionPage() {
  const { activeProjectId } = useProject()
  const navigate = useNavigate()
  const scope = useReadAccessScope(activeProjectId)
  const { can } = useAuth()
  const { t } = useLang()
  if (!can('ingest_document'))
    return (
      <div className={PAGE}>
        <PageBar title={t('fileIntent.ingest.title')} />
        <EmptyState title={t('chain.noPermission')} hint={t('fileIntent.permissionHint')} />
      </div>
    )
  if (
    !can('manage_documents') ||
    !(
      REQ_COMPONENT_KEYS.some((key) => can('add_requirement', key)) ||
      TEST_COMPONENT_KEYS.some((key) => can('add_test', key))
    )
  )
    return (
      <div className={PAGE}>
        <PageBar title={t('fileIntent.ingest.title')} />
        <EmptyState title={t('chain.noPermission')} hint={t('importUx.commitPermission')} />
        <div className={FILL_SCROLL}>
          <IngestionList
            key={scope.key}
            projectId={activeProjectId}
            canIngest={false}
            onOpenDoc={(id) => navigate(specLink(activeProjectId, id))}
          />
        </div>
      </div>
    )
  return <Wizard key={scope.key} />
}

function Wizard() {
  const { t, lang } = useLang()
  const { can, currentUser } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const app = useAppOptional()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const [step, setStep] = useState('source')
  const [proposal, setProposal] = useState(null)
  const [initialPurpose, setInitialPurpose] = useState(null)
  const [ocr, setOcr] = useState(null)
  const [result, setResult] = useState(null)
  const [undecided, setUndecided] = useState(null)
  const [reviewOnly, setReviewOnly] = useState(false)
  const [{ text: error, ref: errorRef }, setProblem] = useState({ text: '' })
  const setError = useCallback((text, ref = '') => setProblem({ text, ref }), [])
  const [busy, setBusy] = useState(false)
  const [listKey, setListKey] = useState(0)
  // İçe aktar merkezinden devredilen dosya (tek seferlik).
  const [sourceBusy, setSourceBusy] = useState(false)
  const [initialJob, setInitialJob] = useState(null)
  const [ocrBody, setOcrBody] = useState(null)
  const [handedFile, setHandedFile] = useState(() => takeHandedFileOnce('ingestion'))
  const wordImport =
    currentUser?.id && canImportOfficeFile(can)
      ? {
          projectId,
          actorId: currentUser.id,
          onCreated: (doc) => {
            invalidateDocumentScope(projectId)
            navigate(specLink(projectId, doc.id))
          },
        }
      : null
  // 7a: yakalama kuralı setleri (kaynak adımındaki seçici); yüklenemezse yerleşik kurallarla sürer.
  const [ruleSets, setRuleSets] = useState([])
  const reloadRuleSets = useCallback(async () => {
    try {
      const r = await listRuleSets(projectId)
      setRuleSets(Array.isArray(r) ? r : r?.data || [])
    } catch {
      setRuleSets([])
    }
  }, [projectId])
  useEffect(() => {
    reloadRuleSets()
  }, [reloadRuleSets])

  const backToTriage = async () => {
    try {
      setProposal(await chain.getIngestion(projectId, proposal.id))
      setStep('triage')
      return true
    } catch (e) {
      setError(importError({ code: e?.code }, t), requestRef(e))
      return false
    }
  }
  const reset = () => {
    setInitialPurpose(null)
    setReviewOnly(false)
    setStep('source')
    setUndecided(null)
    setProposal(null)
    setOcr(null)
    setResult(null)
    setInitialJob(null)
    setHandedFile(null)
    setOcrBody(null)
    setListKey((k) => k + 1)
  }

  const resume = async (p) => {
    if (busy || sourceBusy) return
    setInitialPurpose(null)
    setError('')
    setBusy(true)
    try {
      const { types } = await chain.listDocumentTypes(projectId)
      if (p.previousDocumentId) {
        const { data } = await chain.listSpecDocuments(projectId)
        const doc = data.find((d) => d.id === p.previousDocumentId)
        const type = types.find((x) => x.key === (doc?.typeKey || doc?.type?.key)) || doc?.type
        if (!doc || !type || !canAddToTarget(can, type))
          return setError(t('importUx.targetPermission'))
      } else {
        const targets = types.filter(
          (x) => x.isActive && acceptsIngestion(x) && !isDedicatedType(x),
        )
        if (!(targets.length ? targets : [null]).some((type) => canAddToTarget(can, type)))
          return setError(t('importUx.targetPermission'))
      }
      if (p.status === 'ocr_required') {
        const cached = p === ocr && ocrBody
        const threshold = revisionThreshold(
          cached?.similarityThreshold ?? p.summary?.diff?.similarityThreshold,
        )
        if (p.previousDocumentId && threshold === null)
          return setError(t('importUx.invalidThreshold'))
        const body = {
          sourceDocumentId: p.sourceDocumentId,
          ...(p.summary?.testImport ? { testImport: true } : {}),
          ...(p.previousDocumentId ? { previousDocumentId: p.previousDocumentId } : {}),
          ...cached,
          ...(p.previousDocumentId && threshold !== 0.6 ? { similarityThreshold: threshold } : {}),
          ...(p.captureRuleSetId ? { ruleSetId: p.captureRuleSetId } : {}),
        }
        const again = await chain.createIngestion(projectId, body)
        if (again.status === 'ocr_required') {
          setOcrBody(body)
          setOcr(again)
        } else if (again.code === 'OCR_IN_PROGRESS' || warningPages(again.summary?.ocr).size) {
          const pending = again.code === 'OCR_IN_PROGRESS'
          setInitialJob({
            docId: body.sourceDocumentId,
            fileName: p.sourceFileName,
            view: pending
              ? again.ocr || { state: 'ocr_pending' }
              : { ...again.summary.ocr, state: 'ocr_done' },
            proposal: pending ? null : again,
            errors: 0,
            body,
          })
          setHandedFile(null)
          setListKey((k) => k + 1)
          setOcr(null)
          setStep('source')
        } else {
          setOcr(null)
          setProposal(again)
          setStep('triage')
        }
      } else {
        const full = await chain.getIngestion(projectId, p.id)
        setProposal(full)
        setStep('triage')
      }
    } catch (e) {
      setError(importError({ code: e?.code }, t), requestRef(e))
    } finally {
      setBusy(false)
    }
  }

  const go = (where, res) => {
    const href = resultHref(projectId, where, res)
    if (href) navigate(href)
  }

  const tadFlow = proposal
    ? proposal.summary?.testImport || proposal.summary?.testRevision
    : search.get('tad') === '1'
  const heading = tadFlow
    ? lang === 'en'
      ? 'Import Test Description'
      : 'Test Açıklama Dokümanını İçe Aktar'
    : t('fileIntent.ingest.title')
  return (
    <div className={PAGE} data-testid="ingestion-page">
      <PageBar title={heading} help={tadFlow ? null : t('fileIntent.ingest.desc')}>
        <Stepper step={ocr ? 'source' : step} t={t} />
        {!tadFlow && <ImportFlowBar flow="customerDoc" />}
      </PageBar>
      <div className="-mx-4 empty:hidden">
        <ErrorBanner details={errorRef} onDismiss={() => setError('')}>
          {error}
        </ErrorBanner>
      </div>

      {ocr && (
        <OcrRequired
          proposal={ocr}
          busy={busy}
          onBack={() => {
            setOcr(null)
            setInitialJob(null)
            setListKey((k) => k + 1)
          }}
          onRetry={() => resume(ocr)}
        />
      )}

      {!ocr && step === 'source' && (
        <div className={`space-y-3 ${FILL_SCROLL}`}>
          <SourceStep
            wordImport={wordImport}
            tad={search.get('tad') === '1'}
            key={listKey}
            initialJob={initialJob}
            busy={busy}
            onActivity={setSourceBusy}
            onFileHandled={() => setHandedFile(null)}
            onOcrBody={setOcrBody}
            canUpload={can('write')}
            can={can}
            projectId={projectId}
            initialDocId={search.get('doc') || ''}
            initialTargetId={search.get('target') || ''}
            initialFile={handedFile}
            canIngest
            ruleSets={ruleSets}
            onRuleSetsReload={reloadRuleSets}
            attributeDefs={app?.attributeDefs}
            onStarted={(p, choice) => {
              setInitialPurpose(choice ?? null)
              setProposal(p)
              setStep('triage')
            }}
            onOcr={(p) => {
              setOcr(p)
              setListKey((k) => k + 1)
            }}
          />
          <fieldset disabled={busy || sourceBusy} className="min-w-0 overflow-auto">
            <IngestionList
              projectId={projectId}
              canIngest
              refreshKey={listKey}
              onResume={resume}
              onOpenDoc={(id) => navigate(specLink(projectId, id))}
            />
          </fieldset>
        </div>
      )}

      {!ocr && step === 'triage' && proposal && (
        // Ayıklama tablosu ve alttaki işlem şeridi pencerenin kenarına kadar uzanır.
        <div className="-mx-3 -mb-3 flex min-h-0 flex-1 flex-col">
          <TriageStep
            wordImport={wordImport}
            key={proposal.id}
            actorId={currentUser?.id}
            projectId={projectId}
            proposal={proposal}
            onBack={reset}
            initialPurpose={initialPurpose}
            reviewOnly={reviewOnly}
            onNext={(p, options) => {
              setProposal(p)
              setReviewOnly(false)
              setUndecided(options?.undecided ?? null)
              setStep('commit')
            }}
          />
        </div>
      )}

      {!ocr && step === 'commit' && proposal && (
        <div className={FILL_SCROLL}>
          <CommitStep
            initialPurpose={initialPurpose}
            initialUndecided={undecided}
            wordImport={wordImport}
            projectId={projectId}
            proposal={proposal}
            onBack={backToTriage}
            onShowReview={async () => {
              if (await backToTriage()) setReviewOnly(true)
            }}
            onDone={(res) => {
              // Yeni belge ve gereksinimler proje koleksiyonlarına ve tabloların belge süzgecine hemen
              // yansısın (yoksa "Tablo" görünümü sayfa yenilenene dek boş kalıyordu).
              invalidateDocumentScope(projectId)
              Promise.resolve(app?.refresh?.()).catch(() => {})
              setResult(res)
              setStep('result')
            }}
          />
        </div>
      )}

      {!ocr && step === 'result' && result && (
        <div className={FILL_SCROLL}>
          <ResultStep projectId={projectId} result={result} onGo={go} onRestart={reset} />
        </div>
      )}
    </div>
  )
}
