// ============================================================================
//  ProposalsTab.jsx — Öğenin değişiklik önerileri: kırmızı çizgi (sunucunun kelime
//  düzeyi farkı), durum rozeti, öneren, taban sürüm; kabul / değiştirerek kabul /
//  ret (gerekçe zorunlu) / geri çekme. Hatalar (PROPOSAL_STALE, FOUR_EYES,
//  ITEM_APPROVAL_LOCKED, ITEM_LOCKED, SIGNATURE_*) açık mesajla gösterilir.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'
import { IconLoader } from '../common/Icons.jsx'
import { formatDateTime } from '../../utils/format.js'
import { runSignedVote } from '../../utils/signedVote.js'
import {
  acceptProposal,
  discussionErrorText,
  listProposals,
  rejectProposal,
  withdrawProposal,
} from '../../services/discussionService.js'
import Redline from './Redline.jsx'
import ProposalEditor, { proposalValueText } from './ProposalEditor.jsx'
import { PROPOSAL_STATUS_VOCAB } from './reviewVocab.js'

/** Tek öneri kartı — kampanya bulgu ayrıntısında da kullanılır. */
export function ProposalCard({
  proposal: p,
  me,
  canDecide,
  onAction,
  onPartial,
  onReject,
  busy,
  compact = false,
  fieldLabel,
}) {
  const { t, lang } = useLang()
  const planned = p.field === 'plannedVerificationMethod'
  const v = PROPOSAL_STATUS_VOCAB[p.status] || PROPOSAL_STATUS_VOCAB.open
  const open = p.status === 'open'
  const hasAppliedDiff = p.status === 'partially_accepted' && p.appliedDiff
  const hasRichDiff =
    p.diff?.tables?.length > 0 || p.diff?.formattingOnly || p.diff?.tableComparisonIncomplete
  const label =
    fieldLabel ||
    t(`review.proposal.field.${p.field.startsWith('attributes.') ? 'attr' : p.field}`, {
      key: p.field.slice(11),
    })
  return (
    <article
      data-testid="proposal-card"
      data-proposal-id={p.id}
      data-status={p.status}
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <header className="flex flex-wrap items-center gap-1.5 border-b border-ui-line px-3 py-1.5">
        <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{p.code}</span>
        <Badge tone={v.tone} glyph={v.glyph} data-testid="proposal-status">
          {t(`review.proposal.status.${p.status}`)}
        </Badge>
        <span className="text-xs text-ui-text-2">{label}</span>
        {p.stale && open && (
          <Badge
            tone="warn"
            glyph="!"
            data-testid="proposal-stale"
            title={t('review.proposal.stale.hint')}
          >
            {t('review.proposal.stale')}
          </Badge>
        )}
        <span className="ml-auto text-[11px] text-ui-text-3">
          {t('review.proposal.baseVersion', { v: p.baseVersion })}
        </span>
      </header>
      <div className="space-y-2 px-3 py-2">
        <p className="text-[11px] text-ui-text-3">
          {t('review.proposal.by', {
            name: p.proposer?.name || '',
            at: formatDateTime(p.createdAt),
          })}
        </p>
        <Redline
          diff={planned || (hasAppliedDiff && !hasRichDiff) ? null : p.diff}
          before={proposalValueText(p.field, p.baseValue, lang)}
          after={proposalValueText(p.field, p.proposedValue, lang)}
          compact={compact}
        />
        {p.status === 'partially_accepted' && (
          <div data-testid="proposal-applied">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              {t('review.proposal.applied')}
            </div>
            <Redline
              diff={planned ? null : p.appliedDiff}
              before={proposalValueText(p.field, p.baseValue, lang)}
              after={proposalValueText(p.field, p.appliedValue, lang)}
              compact={compact}
            />
          </div>
        )}
        {p.rationale && (
          <p className="whitespace-pre-wrap break-words text-[13px] text-ui-text">
            <span className="font-semibold text-ui-text-2">{t('review.proposal.rationale')}: </span>
            {p.rationale}
          </p>
        )}
        {p.decidedBy && (
          <p className="text-[11px] text-ui-text-3" data-testid="proposal-decided">
            {t('review.proposal.decidedBy', {
              name: p.decidedBy.name,
              at: formatDateTime(p.decidedAt),
            })}
            {p.decisionReason ? ` — ${p.decisionReason}` : ''}
            {p.appliedVersion != null
              ? ` · ${t('review.proposal.appliedVersion', { v: p.appliedVersion })}`
              : ''}
          </p>
        )}
      </div>
      {open && (
        <footer className="flex flex-wrap gap-1.5 border-t border-ui-line px-3 py-2">
          {canDecide && (
            <>
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => onAction('accept', p)}
                data-testid={`proposal-accept-${p.id}`}
              >
                {t('review.proposal.accept')}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => onPartial(p)}
                data-testid={`proposal-partial-${p.id}`}
              >
                {t('review.proposal.partial')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={() => onReject(p)}
                data-testid={`proposal-reject-${p.id}`}
              >
                {t('review.proposal.reject')}
              </Button>
            </>
          )}
          {p.proposer?.id === me && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAction('withdraw', p)}
              data-testid={`proposal-withdraw-${p.id}`}
            >
              {t('review.proposal.withdraw')}
            </Button>
          )}
        </footer>
      )}
    </article>
  )
}

export default function ProposalsTab({
  entityType,
  entityId,
  row,
  nodeKind,
  canPropose = true,
  canDecide = false,
  methodLabels,
  onApplied,
  onChange,
}) {
  const { t } = useLang()
  const { projectId, refresh } = useApp()
  const { currentUser } = useAuth()
  const [state, setState] = useState({ loading: true, items: [], error: null })
  const [filter, setFilter] = useState('open')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { kind: 'ok'|'err', text }
  const [editor, setEditor] = useState(null) // { proposal? }
  const [rejectTarget, setRejectTarget] = useState(null)
  // Kabulde isteğe bağlı değişiklik talebi (12 §5.7); imzalı baseline'daki öğede talep zorunlu olabilir.
  const [cr, setCr] = useState(NO_CR)
  const { guard, dialog: crDialog } = useChangeRequired({ projectId, entityType, entityId })

  const load = useCallback(async () => {
    try {
      const res = await listProposals(projectId, { entityType, entityId, limit: 100 })
      setState({ loading: false, items: res?.data || [], error: null })
    } catch (error) {
      setState({ loading: false, items: [], error })
    }
  }, [projectId, entityType, entityId])
  useEffect(() => {
    setState({ loading: true, items: [], error: null })
    load()
  }, [load])
  useEffect(() => {
    onChange?.(state.items)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.items])

  const afterApply = async (res) => {
    await load()
    await refresh?.()
    onApplied?.(res)
    if (res?.applied)
      setMsg({
        kind: 'ok',
        text: t('review.proposal.appliedNotice', { v: res.itemVersion }),
      })
  }

  const act = async (kind, p) => {
    setBusy(true)
    setMsg(null)
    try {
      if (kind === 'accept') {
        const res = await runSignedVote(
          (b) => guard((c) => acceptProposal(projectId, p.id, withCrBody(b, c)), cr),
          { expectedVersion: row?.version },
          { entityType, entityId, meaning: 'approve' },
        )
        await afterApply(res)
      } else if (kind === 'withdraw') {
        await withdrawProposal(projectId, p.id)
        await load()
      }
    } catch (e) {
      setMsg({ kind: 'err', text: discussionErrorText(e, t), code: e?.code })
      if (e?.code === 'PROPOSAL_STALE' || e?.code === 'PROPOSAL_NOT_OPEN') await load()
    } finally {
      setBusy(false)
    }
  }

  const shown = useMemo(
    () => state.items.filter((x) => (filter === 'open' ? x.status === 'open' : true)),
    [state.items, filter],
  )
  const openCount = state.items.filter((x) => x.status === 'open').length

  if (state.loading)
    return (
      <div className="flex justify-center py-8 text-ui-text-3" role="status">
        <IconLoader size={16} className="animate-spin" />
      </div>
    )
  if (state.error)
    return (
      <p
        role="alert"
        data-testid="proposals-error"
        className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
      >
        {state.error.message}
      </p>
    )

  return (
    <div className="space-y-3" data-testid="proposals-tab">
      <div className="flex flex-wrap items-center gap-2">
        {canPropose && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => setEditor({})}
            data-testid="proposal-new"
          >
            {t('review.proposal.new')}
          </Button>
        )}
        {canDecide && openCount > 0 && (
          <div className="min-w-[14rem] max-w-xs flex-1">
            <ChangeLinkField
              hideWhenNone
              projectId={projectId}
              entityType={entityType}
              entityId={entityId}
              value={cr}
              onChange={setCr}
            />
          </div>
        )}
        <span
          role="group"
          aria-label={t('review.thread.filters')}
          className="ml-auto inline-flex gap-1"
        >
          {['open', 'all'].map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              data-testid={`proposal-filter-${f}`}
              className={`ui-focus h-6 rounded-full border px-2 text-[11px] font-semibold ${
                filter === f
                  ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                  : 'border-ui-line text-ui-text-2'
              }`}
            >
              {t(`review.proposal.filter.${f}`)} {f === 'open' ? openCount : state.items.length}
            </button>
          ))}
        </span>
      </div>
      {msg && (
        <p
          role={msg.kind === 'err' ? 'alert' : 'status'}
          data-testid={msg.kind === 'err' ? 'proposal-action-error' : 'proposal-action-ok'}
          data-code={msg.code || undefined}
          className={`rounded-md px-3 py-2 text-[13px] ${
            msg.kind === 'err' ? 'bg-ui-err-bg text-ui-err' : 'bg-ui-ok-bg text-ui-ok'
          }`}
        >
          {msg.text}
        </p>
      )}
      {shown.length === 0 ? (
        <EmptyState title={t('review.proposal.empty')} hint={t('review.proposal.emptyHint')} />
      ) : (
        <div className="space-y-2.5">
          {shown.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              me={currentUser?.id}
              canDecide={canDecide}
              busy={busy}
              compact
              onAction={act}
              onPartial={(pp) => setEditor({ proposal: pp })}
              onReject={setRejectTarget}
            />
          ))}
        </div>
      )}
      <ProposalEditor
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        projectId={projectId}
        entityType={entityType}
        entityId={entityId}
        row={row}
        nodeKind={nodeKind}
        proposal={editor?.proposal || null}
        methodLabels={methodLabels}
        onDone={(res) => (editor?.proposal ? afterApply(res) : load())}
      />
      {crDialog}
      <ReasonModal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        tone="primary"
        title={t('review.proposal.reject.title')}
        itemLabel={rejectTarget?.code}
        hint={t('review.proposal.reject.hint')}
        confirmLabel={t('review.proposal.reject')}
        onConfirm={async (reason) => {
          try {
            await rejectProposal(projectId, rejectTarget.id, reason)
          } catch (e) {
            setMsg({ kind: 'err', text: discussionErrorText(e, t), code: e?.code })
          }
          setRejectTarget(null)
          await load()
        }}
      />
    </div>
  )
}
