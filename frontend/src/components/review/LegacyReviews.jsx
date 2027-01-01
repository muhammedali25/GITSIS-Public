// ============================================================================
//  LegacyReviews.jsx — Çıktılar'da salt okunur "Eski gözden geçirmeler" (07-belge-onayi 2.3).
//  Gözden geçirme kampanyaları arayüzden kalktı; eski kayıtlar silinmez. Projede başlatılmış
//  kampanya varsa: kod + başlık, durum, tarihler, karar özeti; kapanmış olanın değişmez kaydı
//  Word olarak indirilir. Eski kampanya ve bulgu bağları ilgili kaydı salt okunur açar.
// ============================================================================
import { canExportDocumentScope } from '../../utils/documentExportScope.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { useEffect, useRef, useState } from 'react'
import { Link, useInRouterContext, useMatch, useSearchParams } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import Modal from '../common/Modal.jsx'
import { copyToClipboard } from '../../utils/unsavedText.js'
import LoadError from '../common/LoadError.jsx'
import HeadingHelp from '../common/HeadingHelp.jsx'
import { LIST_HEAD } from '../common/pageClasses.js'
import {
  downloadReport,
  getCampaign,
  getFinding,
  listCampaigns,
} from '../../services/reviewService.js'
import { saveBlob } from '../../utils/download.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'
import { formatDate } from '../../utils/format.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

const STATUSES = ['open', 'in_disposition', 'closed', 'cancelled']

/** Taslak (hiç başlamamış) kampanya kayıt değildir; yalnız başlamış olanlar listelenir. */
export const legacyRows = (rows) =>
  (Array.isArray(rows) ? rows : []).filter((c) => c?.id && STATUSES.includes(c.status))

function dateRange(c) {
  const start = c.openedAt || c.createdAt
  const end = c.closedAt || c.cancelledAt
  return end ? `${formatDate(start)} – ${formatDate(end)}` : formatDate(start)
}

export default function LegacyReviews({ projectId }) {
  const inRouter = useInRouterContext()
  return inRouter ? (
    <RoutedLegacyReviews projectId={projectId} />
  ) : (
    <LegacyReviewRecords key={projectId} projectId={projectId} />
  )
}

function RoutedLegacyReviews({ projectId }) {
  const [params] = useSearchParams()
  const match = useMatch('/p/:projectId/:page/*')
  if (match && match.params.projectId !== projectId) return null
  const campaignId = params.get('c')
  const findingId = params.get('finding')
  const all = new URLSearchParams(params)
  all.delete('c')
  all.delete('finding')
  return (
    <LegacyReviewRecords
      key={JSON.stringify([projectId, campaignId, findingId])}
      projectId={projectId}
      campaignId={campaignId}
      findingId={findingId}
      allSearch={all.toString()}
    />
  )
}

const hasDocumentScope = (c) => ['document', 'nodes'].includes(c.scope?.type)

function LegacyReviewRecords({ projectId, campaignId, findingId, allSearch }) {
  const { t, lang } = useLang()
  const [rows, setRows] = useState(null)
  const auth = useSafeAuth()
  const { documents } = useSpecDocuments(projectId, Boolean(rows?.some(hasDocumentScope)))
  const canDownload = (c) =>
    c.status === 'closed' &&
    (!hasDocumentScope(c) ||
      canExportDocumentScope(projectId, [c.scope.documentId], documents, auth))
  const [campaignError, setCampaignError] = useState(null)
  const [findingResult, setFindingResult] = useState(null)
  const [busy, setBusy] = useState([])
  // İndirmesi biten son kayıt ve simgesinin sonucu.
  const [downloadedId, setDownloadedId] = useState(null)
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const [summary, setSummary] = useState(null)
  const [status, setStatus] = useState(null)
  const headingRef = useRef(null)
  const campaignRef = useRef(null)
  const findingRef = useRef(null)
  const mounted = useRef(false)
  const hasTarget = Boolean(campaignId || findingId)
  const CampaignTitle = campaignId ? 'h3' : 'p'

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!projectId) return undefined
    let alive = true

    async function load() {
      let visible
      try {
        if (campaignId) {
          const campaign = await getCampaign(projectId, campaignId)
          visible = legacyRows(campaign?.id === campaignId ? [campaign] : [])
        } else {
          visible = findingId
            ? []
            : legacyRows((await listCampaigns(projectId, { limit: 200 }))?.data)
        }
      } catch (error) {
        if (alive) {
          setRows([])
          setCampaignError(error)
        }
        return
      }
      if (!alive) return
      setRows(visible)
      if (!visible.length || !campaignId || !findingId) return

      try {
        const finding = await getFinding(projectId, campaignId, findingId)
        if (alive)
          setFindingResult({
            finding:
              finding?.id === findingId && finding.campaignId === campaignId ? finding : null,
          })
      } catch (error) {
        if (alive) setFindingResult({ error })
      }
    }

    void load()
    return () => {
      alive = false
    }
  }, [projectId, campaignId, findingId])

  const targetReady =
    hasTarget && rows !== null && (!rows.length || !findingId || findingResult !== null)
  useEffect(() => {
    if (targetReady) (findingRef.current || campaignRef.current || headingRef.current)?.focus()
  }, [targetReady])

  if (!projectId || (!hasTarget && !rows?.length)) return null

  const download = async (c) => {
    if (!canDownload(c) || busy.includes(c.id)) return
    setBusy((ids) => [...ids, c.id])
    try {
      const { blob, filename } = await downloadReport(projectId, c.id, { format: 'docx', lang })
      if (mounted.current) {
        saveBlob(blob, filename)
        setDownloadedId(c.id)
        fireDownloaded()
      }
    } catch (e) {
      if (mounted.current) emitApiError(e)
    } finally {
      if (mounted.current) setBusy((ids) => ids.filter((id) => id !== c.id))
    }
  }

  return (
    <section
      aria-labelledby="out-legacy-reviews"
      className="card overflow-hidden"
      data-testid="outputs-legacy-reviews"
    >
      <div className={LIST_HEAD}>
        <HeadingHelp title={t('bo.legacy.title')} help={t('bo.legacy.hint')}>
          <h2
            id="out-legacy-reviews"
            ref={headingRef}
            tabIndex={hasTarget ? -1 : undefined}
            className="text-sm font-bold text-ui-text"
          >
            {t('bo.legacy.title')}
          </h2>
        </HeadingHelp>
        <div className="ml-auto flex items-center gap-2">
          {status && (
            <Button size="sm" onClick={() => setStatus(null)}>
              {t(`bo.legacy.status.${status}`)} ·{' '}
              {lang === 'en' ? 'Clear filter' : 'Süzgeci temizle'}
            </Button>
          )}
          {hasTarget && (
            <Link
              to={{ search: allSearch }}
              className="ui-focus rounded text-[13px] text-ui-accent-soft-fg hover:underline"
            >
              {t('review.back')}
            </Link>
          )}
        </div>
      </div>
      {summary && (
        <Modal open onClose={() => setSummary(null)} title={summary.title}>
          <ul className="space-y-2 text-sm text-ui-text">
            {summary.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </Modal>
      )}
      {rows === null && (
        <p role="status" className="p-4 text-[13px] text-ui-text-2">
          <span className="gx-wait">{t('eksikD.loading.campaign')}</span>
        </p>
      )}
      {campaignError && <LoadError error={campaignError} />}
      {rows?.length === 0 && !campaignError && (
        <p role="alert" className="p-4 text-[13px] text-ui-text-2">
          {t('eksikD.err.notFound')}
        </p>
      )}
      {Boolean(rows?.length) && (
        <ul className="divide-y divide-ui-line">
          {rows
            .filter((c) => !status || c.status === status)
            .map((c) => {
              const counts = c.counts || {}
              const participants = c.participants?.filter((p) => !p.removed)
              const openFindings =
                counts.openFindings ??
                Object.values(counts.openFindingsBySeverity || {}).reduce(
                  (total, n) => total + n,
                  0,
                )
              const title = [c.code, c.title].filter(Boolean).join(' · ') || t('bo.legacy.title')
              const lines = [
                t(`bo.legacy.status.${c.status}`),
                dateRange(c),
                t('bo.legacy.verdicts', {
                  n: counts.verdicts ?? participants?.filter((p) => p.verdict).length ?? 0,
                  m: counts.reviewers ?? participants?.length ?? 0,
                }),
                t('bo.legacy.findings', { n: counts.findings ?? 0, open: openFindings }),
              ]
              return (
                <li
                  {...actionTarget}
                  key={c.id}
                  data-testid={`legacy-review-${c.id}`}
                  className="flex min-h-11 items-center gap-4 px-4 py-1.5 text-[13px] hover:bg-ui-surface-2"
                >
                  <div className="min-w-0 flex-1 items-center gap-4 lg:flex">
                    <CampaignTitle
                      ref={campaignId ? campaignRef : undefined}
                      tabIndex={campaignId ? -1 : undefined}
                      className="flex min-w-0 flex-1 items-center gap-4 font-semibold text-ui-text"
                    >
                      {c.code && (
                        <span className="min-w-20 shrink-0 font-mono text-xs text-ui-accent-soft-fg">
                          {c.code}
                        </span>
                      )}
                      <span className="truncate" title={c.title}>
                        {c.title}
                      </span>
                    </CampaignTitle>
                    <p className="text-ui-text-2" data-testid={`legacy-review-meta-${c.id}`}>
                      {lines.join(' · ')}
                    </p>
                  </div>
                  {canDownload(c) && (
                    <Button
                      variant="ghost"
                      loading={busy.includes(c.id)}
                      data-context-delegate=""
                      onClick={() => download(c)}
                      aria-label={t('bo.legacy.downloadOf', { code: c.code || c.title || '' })}
                      title={t('bo.legacy.downloadHint')}
                      data-testid={`legacy-review-download-${c.id}`}
                    >
                      <OutcomeIcon
                        an="indir"
                        signal={downloadedId === c.id ? downloaded : null}
                        size={14}
                      />{' '}
                      {t('bo.legacy.download')}
                    </Button>
                  )}
                  <ContextActions
                    label={title}
                    items={[
                      {
                        key: 'summary',
                        label: lang === 'en' ? 'Show review summary' : 'İnceleme özetini göster',
                        onSelect: () => setSummary({ title, lines }),
                      },
                      canDownload(c) && {
                        key: 'word',
                        label: lang === 'en' ? 'Download Word report' : 'Word raporunu indir',
                        disabled: busy.includes(c.id),
                        onSelect: () => download(c),
                      },
                      c.code && {
                        key: 'copy',
                        label: lang === 'en' ? 'Copy review code' : 'İnceleme kodunu kopyala',
                        onSelect: async () => {
                          const ok = await copyToClipboard(c.code)
                          emitNotice(
                            ok ? 'tpl.reimp.copied' : 'tpl.reimp.copyFailed',
                            ok ? 'success' : 'error',
                          )
                        },
                      },
                      !hasTarget &&
                        !status &&
                        rows.some((row) => row.status !== c.status) && {
                          key: 'filter',
                          label: lang === 'en' ? 'Show same status' : 'Aynı durumdakileri göster',
                          onSelect: () => setStatus(c.status),
                        },
                    ]}
                  />
                </li>
              )
            })}
        </ul>
      )}
      {Boolean(rows?.length) && findingId && (
        <div className="border-t border-ui-line px-4 py-3 text-[13px]">
          {findingResult === null ? (
            <p role="status">
              <span className="gx-wait">{t('app.loading')}</span>
            </p>
          ) : findingResult.error ? (
            <LoadError error={findingResult.error} />
          ) : findingResult.finding ? (
            <LegacyFinding finding={findingResult.finding} headingRef={findingRef} />
          ) : (
            <p role="alert">{t('eksikD.err.notFound')}</p>
          )}
        </div>
      )}
    </section>
  )
}

function LegacyFinding({ finding, headingRef }) {
  const { t } = useLang()
  return (
    <>
      <h3 ref={headingRef} tabIndex={-1} className="font-semibold">
        {t('review.finding.text')} {finding.code}
      </h3>
      <p className="text-ui-text-2">
        {[
          finding.itemCode,
          t(`review.findingStatus.${finding.status}`),
          t(`review.severity.${finding.severity}`),
          finding.author?.name,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="mt-2 whitespace-pre-wrap break-words">{finding.text}</p>
    </>
  )
}
