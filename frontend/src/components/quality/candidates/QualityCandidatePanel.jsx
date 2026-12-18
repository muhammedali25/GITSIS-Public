import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Button, Select } from '../../ui/index.js'
import SharedReasonModal from '../../common/ReasonModal.jsx'
import ProposalEditor from '../../review/ProposalEditor.jsx'
import { useT } from '../../rich/useT.js'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { useAuth } from '../../../context/AuthContext.jsx'
import {
  decideQualityCandidate,
  getQualityCandidateRequirement,
  listQualityCandidates,
} from '../../../services/qualityCandidateService.js'
import QualityCandidateCard, { decisionLabel } from './QualityCandidateCard.jsx'
import useQualityCandidateScan from './useQualityCandidateScan.js'

const PAGE_SIZE = 25
const statuses = ['open', 'waived', 'stale', 'all']

function CandidatePanelSession({ projectId, documentId, actorId, family, hrefOf }) {
  const t = useT()
  const [selection, setSelection] = useState({ family, status: 'open', offset: 0 })
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [deciding, setDeciding] = useState(null)
  const [proposal, setProposal] = useState(null)
  const [proposalError, setProposalError] = useState(null)
  const [opening, setOpening] = useState(false)
  const action = useRef(null)
  const { status, offset } = selection.family === family ? selection : { status: 'open', offset: 0 }
  const queryKey = JSON.stringify([family, status, offset, refresh])
  const current = result?.key === queryKey ? result : null
  const reload = useCallback(() => setRefresh((n) => n + 1), [])
  const scan = useQualityCandidateScan(projectId, documentId, actorId, reload)

  useLayoutEffect(() => {
    const controller = new AbortController()
    listQualityCandidates(
      projectId,
      { documentId: documentId || undefined, family, status, offset, limit: PAGE_SIZE },
      {
        signal: controller.signal,
        expectedActorId: actorId,
      },
    ).then(
      (page) => {
        if (!controller.signal.aborted) setResult({ key: queryKey, page })
      },
      (error) => {
        if (!controller.signal.aborted && !error?.actorChanged)
          setResult({ key: queryKey, failed: true })
      },
    )
    return () => controller.abort()
  }, [actorId, documentId, family, offset, projectId, queryKey, status])

  useLayoutEffect(() => () => action.current?.abort(), [])

  const openProposal = async (endpoint) => {
    if (action.current) return
    const controller = new AbortController()
    action.current = controller
    setOpening(true)
    setProposalError(null)
    try {
      const row = await getQualityCandidateRequirement(projectId, endpoint.id, {
        signal: controller.signal,
        expectedActorId: actorId,
      })
      if (controller.signal.aborted) return
      if (row?.id !== endpoint.id || row.version !== endpoint.version)
        throw new Error('requirement changed')
      setProposal({ family, row })
    } catch (error) {
      if (!controller.signal.aborted && !error?.actorChanged) setProposalError(family)
    } finally {
      if (!controller.signal.aborted) {
        action.current = null
        setOpening(false)
      }
    }
  }

  const saveDecision = async (reason) => {
    if (action.current) return
    const controller = new AbortController()
    action.current = controller
    try {
      await decideQualityCandidate(projectId, deciding.candidate.id, {
        documentId,
        waived: deciding.candidate.status !== 'waived',
        reason,
        signal: controller.signal,
        expectedActorId: actorId,
      })
      if (!controller.signal.aborted) {
        setDeciding(null)
        if (offset > 0 && status !== 'all' && current?.page?.items.length === 1) {
          setSelection({ family, status, offset: Math.max(0, offset - PAGE_SIZE) })
        }
        reload()
      }
    } catch (error) {
      if (!controller.signal.aborted && !error?.actorChanged) throw error
    } finally {
      if (!controller.signal.aborted) action.current = null
    }
  }

  const page = current?.page
  const candidate = deciding?.family === family ? deciding.candidate : null
  const row = proposal?.family === family ? proposal.row : null
  const reportStatus = (next) => setSelection({ family, status: next, offset: 0 })
  const move = (next) => setSelection({ family, status, offset: next })

  return (
    <div className="min-w-0 space-y-3" data-testid="quality-candidate-panel">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="space-y-1 text-sm font-medium text-ui-text">
          <span className="block">{t('qa.candidates.status')}</span>
          <Select value={status} onChange={(e) => reportStatus(e.target.value)}>
            {statuses.map((value) => (
              <option key={value} value={value}>
                {t(`qa.candidates.${value}`)}
              </option>
            ))}
          </Select>
        </label>
        <Button
          variant="primary"
          onClick={scan.start}
          aria-busy={scan.busy || undefined}
          disabled={scan.busy}
        >
          {t('qa.candidates.start')}
        </Button>
      </div>
      <p className="text-sm text-ui-text-2">{t('qa.candidates.advisory')}</p>
      {scan.busy && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('qa.candidates.running')}
        </p>
      )}
      {scan.job?.state === 'done' && (
        <p role="status" className={`text-sm ${scan.job.partial ? 'text-ui-warn' : 'text-ui-ok'}`}>
          {t(scan.job.partial ? 'qa.candidates.partial' : 'qa.candidates.done')}
        </p>
      )}
      {scan.job?.state === 'failed' && (
        <p role="alert" className="text-sm text-ui-err">
          {t(
            scan.job.errorCode === 'QUALITY_CANDIDATE_STALE'
              ? 'qa.candidates.scanStale'
              : 'qa.candidates.scanFailed',
          )}
        </p>
      )}
      {proposalError === family && (
        <p role="alert" className="text-sm text-ui-err">
          {t('qa.candidates.proposalError')}
        </p>
      )}
      {!current && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('qa.candidates.loading')}
        </p>
      )}
      {current?.failed && (
        <p role="alert" className="text-sm text-ui-err">
          {t('qa.candidates.error')}
        </p>
      )}
      {page?.items.length === 0 && (
        <p className="text-sm text-ui-text-2">{t('qa.candidates.empty')}</p>
      )}
      {page?.items.map((item) => (
        <QualityCandidateCard
          key={item.id}
          candidate={item}
          hrefOf={hrefOf}
          onPropose={openProposal}
          onDecide={(selected) => setDeciding({ family, candidate: selected })}
          busy={opening}
        />
      ))}
      {page && (offset > 0 || page.total > PAGE_SIZE) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span aria-live="polite" className="text-xs tabular-nums text-ui-text-2">
            {t('qa.candidates.range', {
              from: page.items.length ? offset + 1 : 0,
              to: Math.min(offset + page.items.length, page.total),
              total: page.total,
            })}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={!offset}
            onClick={() => move(Math.max(0, offset - PAGE_SIZE))}
          >
            {t('qa.candidates.previous')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={offset + PAGE_SIZE >= page.total}
            onClick={() => move(offset + PAGE_SIZE)}
          >
            {t('qa.candidates.next')}
          </Button>
        </div>
      )}
      {candidate && (
        <SharedReasonModal
          open
          title={t(decisionLabel(candidate))}
          confirmLabel={t(decisionLabel(candidate))}
          hint={t('qa.candidates.reason')}
          tone="primary"
          onClose={() => setDeciding(null)}
          onConfirm={saveDecision}
        />
      )}
      {row && (
        <ProposalEditor
          open
          projectId={projectId}
          expectedActorId={actorId}
          entityType="requirement"
          entityId={row.id}
          initialField="description"
          row={row}
          onClose={() => setProposal(null)}
          onDone={() => setProposal(null)}
        />
      )}
    </div>
  )
}

export default function QualityCandidatePanel({ projectId, documentId = null, ...props }) {
  const { currentUser } = useAuth()
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !currentUser?.id) return null
  return (
    <CandidatePanelSession
      key={JSON.stringify([access.key, documentId])}
      projectId={projectId}
      documentId={documentId}
      {...props}
      actorId={currentUser.id}
    />
  )
}
