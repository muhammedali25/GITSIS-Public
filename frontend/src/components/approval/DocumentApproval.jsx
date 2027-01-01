import MeasuredReveal from '../common/MeasuredReveal.jsx'
import '../../styles/interactionDetails.css'
// ============================================================================
//  DocumentApproval.jsx — belge başlığındaki onay düğmesi ve paneli (07-belge-onayi-tasarimi §2.2,
//  §5). Onayın birimi belgedir: taslak → onayda (tur) → onaylandı.
//  Sade panel: tek satır durum (durum · Tur n · a/n), tek satır soluk ayrıntı, onaylayanlar, her
//  durumda TEK birincil iş ve kalan her şey tek "⋯" menüsünde:
//    * onaylayan: "Onayla" (tek tık; isteğe bağlı not "Not ekle" ile) + tek ikincil "Düzeltme iste"
//      (not zorunlu; not alanı yalnız bu seçilince açılır); menüde "Kararımı geri al", "Onayı devret";
//    * belge yöneticisi (sahip, Proje Yürütücüsü, Proje Teknik Yürütücüsü, Yönetici): taslakta
//      "Onaya gönder" (not / son tarih "Not / son tarih ekle" ardında), açık turda yalnız bekleyen
//      varsa "Hatırlat"; menüde "Düzeltmeleri yaptım", "Onaydan geri çek", "Belge yetkileri",
//      "Onayı devret", "Yeniden aç", imza özeti;
//    * okur: durum ve onaylayanların karar durumu (taslakta geçmiş tur varsa nötr "Taslak").
//  Gönder ve geri çek imza akışından geçer (runSignedVote); geri çekme gerekçesi en az 3 harf ya da
//  rakam. Kurallar sunucudadır; `rights` ne gösterileceğini söyler. `?approval=1` paneli açar,
//  `?changes=1` değişiklik panelini (ilk yükleme başarısız olsa da parametreler tüketilir).
// ============================================================================
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canExportStructured } from '../../utils/documentOwnership.js'
import '../../styles/interactionDetails.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import Modal from '../common/Modal.jsx'
import { Badge, Button, Menu } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { documentApprovalErrorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { runSignedVote } from '../../utils/signedVote.js'
import { IconBell, IconCheckCircle, IconMore, IconSend } from '../common/Icons.jsx'
import { DueTag, DueDateField } from './ApprovalDue.jsx'
import {
  HandoverHistory,
  DelegateForm,
  InlineForm,
  canDelegate,
  reasonOk,
  useSignOff,
} from './DocumentApprovalExtras.jsx'
import DocumentPermissions from './DocumentPermissions.jsx'
import ReopenDocumentDialog from './ReopenDocumentDialog.jsx'
import { isDocumentManager } from './approvalState.js'
import {
  changesSince,
  decideApproval,
  getApprovalView,
  getRound,
  remindApproval,
  resubmitApproval,
  sendForApproval,
  withdrawDecision,
  withdrawRound,
} from '../../services/documentApprovalService.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

/** Hatırlatma için kalan süre: "{n} dakika" ya da "{h} saat {m} dakika". */
export function waitText(seconds, t) {
  const min = Math.max(1, Math.ceil((Number(seconds) || 0) / 60))
  if (min < 60) return t('ekf.remind.wait.min', { n: min })
  return t('ekf.remind.wait.hour', { h: Math.floor(min / 60), m: min % 60 })
}

/** Onaylayanın karar durumu: waiting | approved | invalidated | changes | answered. */
export function approverState(decision) {
  if (!decision?.decision) return 'waiting'
  if (decision.decision === 'approve') return decision.valid === false ? 'invalidated' : 'approved'
  return decision.valid === false ? 'answered' : 'changes'
}

/** Kararı beklenen durumlar (düzeltme isteyip yanıt bekleyen onaylayan bunlardan değildir). */
export const WAITING_STATES = ['waiting', 'invalidated', 'answered']

const STATE_TONE = {
  waiting: 'neutral',
  approved: 'ok',
  invalidated: 'warn',
  changes: 'warn',
  answered: 'neutral',
}

/** Gönderimi engelleyen nedenler (istemcide bilinenler; sunucu yine denetler). */
export function sendBlockers(view, itemCount = null) {
  const out = []
  const list = view?.approvers || []
  const min = Math.max(1, view?.policy?.minApprovers ?? view?.minApprovers ?? 1)
  if (itemCount === 0) out.push({ key: 'bo.send.block.empty' })
  if (list.length === 0) out.push({ key: 'bo.send.block.none' })
  else if (list.length < min) out.push({ key: 'bo.send.block.min', vars: { n: min } })
  const fourEyes = view?.policy?.requireFourEyes ?? view?.requireFourEyes
  if (fourEyes && view?.owner?.id && list.some((a) => a.id === view.owner.id))
    out.push({ key: 'bo.send.block.owner' })
  return out
}

/** Açık turda kararı beklenen biri var mı (Hatırlat yalnız o zaman sunulur). */
export function someoneWaiting(view) {
  if (view?.state !== 'open') return false
  const round = view.currentRound
  if (Array.isArray(round?.waitingOn)) return round.waitingOn.length > 0
  const decisions = new Map((round?.decisions || []).map((d) => [d.userId, d]))
  return (view.approvers || []).some((a) =>
    WAITING_STATES.includes(approverState(decisions.get(a.id))),
  )
}

function failText(e, t) {
  if (e?.code === 'FOUR_EYES') return t('bo.err.FOUR_EYES_DOCUMENT')
  const text = documentApprovalErrorText(e, t, String(e?.message || e))
  // Kalite kapısı (409 QUALITY_REQUIRED): engelleyen maddelerin kodları eklenir.
  const codes = (e?.code === 'QUALITY_REQUIRED' ? e?.data?.items || [] : [])
    .map((i) => i?.code)
    .filter(Boolean)
  return codes.length ? `${text} (${codes.join(', ')})` : text
}

/** Karar sonrası bildirim: tamamlandı / bekleyen değişiklik / dört göz / kaydedildi. */
export function decisionNotice(completion, t, pending = 0) {
  const c = completion || {}
  if (c.completed) return t('bo.dec.completed')
  if (c.blockedBy === 'PENDING_CHANGES') {
    const hidden = Number(c.extra?.hiddenPendingCount) || 0
    const n = c.extra?.pendingChangeCount ?? pending
    const base = n > 0 ? t('bo.pending.blocks', { n }) : t('bo.err.PENDING_CHANGES')
    return hidden > 0 ? `${base} ${t('bo.pending.hidden', { n: hidden })}` : base
  }
  if (c.blockedBy === 'FOUR_EYES') return t('bo.dec.blockedFourEyes')
  return t('bo.dec.saved')
}

/**
 * `?approval=1` → paneli açar; `?changes=1` → `onOpenChanges` varsa değişiklik paneli açılır. İki
 * parametre de kaldırılır. Yalnız yönlendirici içinde çizilir.
 */
function ApprovalParam({ onOpen, onOpenChanges }) {
  const [params, setParams] = useSearchParams()
  const wantApproval = params.get('approval') === '1'
  const wantChanges = params.get('changes') === '1' && Boolean(onOpenChanges)
  useEffect(() => {
    if (!wantApproval && !wantChanges) return
    if (wantChanges) onOpenChanges()
    else onOpen()
    setParams(
      (p) => {
        const x = new URLSearchParams(p)
        x.delete('approval')
        if (wantChanges) x.delete('changes')
        return x
      },
      { replace: true },
    )
    // onOpenChanges her çizimde yeni bir işlev olabilir; yalnız parametre tetikler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantApproval, wantChanges, onOpen, setParams])
  return null
}

function RemindResult({ result, approvers }) {
  const { t } = useLang()
  const nameOf = new Map((approvers || []).map((a) => [a.id, a.name]))
  const names = (result.reminded || []).map((id) => nameOf.get(id) || id).join(', ')
  const skipped = result.skipped || []
  return (
    <div className="space-y-1" data-testid="doc-approval-remind-result">
      <p
        role="status"
        className={`rounded-md px-3 py-2 text-[13px] ${names ? 'bg-ui-ok-bg text-ui-ok' : 'bg-ui-warn-bg text-ui-warn'}`}
      >
        {names ? t('ekf.remind.done', { names }) : t('ekf.remind.none')}
      </p>
      {skipped.length > 0 && (
        <ul className="rounded-md bg-ui-surface-2 px-3 py-2 text-[13px] text-ui-text-2">
          {skipped.map((s) => (
            <li key={s.userId} data-testid={`doc-approval-remind-skip-${s.userId}`}>
              {s.name || nameOf.get(s.userId) || s.userId} —{' '}
              {t(`ekf.remind.reason.${s.reason}`, { wait: waitText(s.retryAfterSeconds, t) })}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Onaylayanlar ve karar durumları (herkes görür). */
function ApproverList({ view }) {
  const { t } = useLang()
  const completed = view.state === 'completed'
  // pastRounds is ordered by descending round number.
  const round = completed
    ? view.pastRounds?.find((r) => r.status === 'completed')
    : view.currentRound
  const decisions = new Map((round?.decisions || []).map((d) => [d.userId, d]))
  const approvers = completed
    ? round?.approverIds?.map((id) => ({ id, name: decisions.get(id)?.name || id }))
    : view.approvers
  if (!approvers?.length)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="doc-approval-no-approvers">
        {t(completed ? 'bo.panel.noCompletedApprovers' : 'bo.panel.noApprovers')}
      </p>
    )
  return (
    <ul className="divide-y divide-ui-line" data-testid="doc-approval-approvers">
      {approvers.map((a) => {
        const d =
          decisions.get(a.id) || (a.decision ? { decision: a.decision, valid: a.valid } : null)
        const st = approverState(d)
        const showState = view.state !== 'draft' && (!completed || Boolean(d?.decision))
        return (
          <li
            key={a.id}
            className="py-1.5 text-sm"
            data-testid={`doc-approval-approver-${a.id}`}
            data-state={showState ? st : undefined}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium text-ui-text">
                {a.name}
                {a.id === view.currentUserId && (
                  <span className="ml-1 text-xs text-ui-text-3">{t('ap.person.you')}</span>
                )}
              </span>
              {showState && (
                <Badge tone={STATE_TONE[st]} className="shrink-0">
                  {t(`bo.st.${st}`)}
                </Badge>
              )}
            </div>
            {showState && st === 'changes' && d?.comment && (
              <p
                className="mt-0.5 text-[13px] text-ui-text-2"
                data-testid={`doc-approval-comment-${a.id}`}
              >
                “{d.comment}”
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Tur ayrıntısı (geçmiş turlar): kararlar, kapanış gerekçesi, bu turda değişen bloklar. */
function RoundDetail({ projectId, docId, roundId }) {
  const { t } = useLang()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    getRound(projectId, docId, roundId)
      .then((r) => live && setData(r))
      .catch((e) => live && setErr(documentApprovalErrorText(e, t, String(e))))
    return () => {
      live = false
    }
  }, [projectId, docId, roundId, t])
  if (err)
    return (
      <p role="alert" className="text-[13px] text-ui-err">
        {err}
      </p>
    )
  if (!data) return <p className="text-[13px] text-ui-text-3">{t('bo.panel.loading')}</p>
  const blocks = data.changes?.blocks || []
  return (
    <div
      className="space-y-2 pl-2 text-[13px]"
      data-testid={`doc-approval-round-detail-${roundId}`}
    >
      <ul className="space-y-1">
        {(data.decisions || []).map((d) => (
          <li key={d.userId}>
            <span className="font-medium text-ui-text">{d.name}</span> —{' '}
            {t(`bo.st.${approverState(d)}`)} · {formatDateTime(d.decidedAt)}
            {d.comment && <span className="block text-ui-text-3">“{d.comment}”</span>}
          </li>
        ))}
      </ul>
      {data.closeReason && (
        <p className="text-ui-text-2">{t('bo.round.reason', { reason: data.closeReason })}</p>
      )}
      <p className="text-ui-text-2">
        {t('bo.round.changes', { n: data.changes?.total ?? blocks.length })}
      </p>
      {blocks.length > 0 && (
        <ul className="max-h-32 overflow-y-auto">
          {blocks.map((b) => (
            <li key={b.nodeId} className="truncate">
              <span className="font-mono text-xs">{b.code || ''}</span> {b.title || ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function PastRounds({ projectId, docId, rounds }) {
  const { t } = useLang()
  const [openId, setOpenId] = useState(null)
  if (!rounds?.length) return null
  return (
    <details data-testid="doc-approval-past">
      <summary className="ui-focus cursor-pointer py-1 text-xs font-semibold uppercase tracking-wide text-ui-text-3">
        {t('bo.round.past', { n: rounds.length })}
      </summary>
      <ul className="mt-1 divide-y divide-ui-line">
        {rounds.map((r) => {
          const approvedBy = (r.decisions || [])
            .filter((d) => d.decision === 'approve' && d.valid !== false)
            .map((d) => d.name)
          return (
            <li key={r.id} className="py-1">
              <button
                type="button"
                className="ui-focus flex min-h-6 w-full flex-col items-start text-left text-[13px] hover:bg-ui-surface-2"
                aria-expanded={openId === r.id}
                data-round-toggle=""
                onClick={() => setOpenId((x) => (x === r.id ? null : r.id))}
                data-testid={`doc-approval-round-${r.id}`}
              >
                <span className="font-medium text-ui-text">
                  {t('bo.round.row', {
                    no: r.no,
                    status: t(`bo.round.status.${r.status}`),
                    date: formatDateTime(r.completedAt || r.closedAt || r.sentAt),
                  })}
                </span>
                {approvedBy.length > 0 && (
                  <span className="text-ui-text-3">
                    {t('bo.round.approvedBy', { names: approvedBy.join(', ') })}
                  </span>
                )}
              </button>
              <MeasuredReveal open={openId === r.id}>
                <div className="gx-round-detail gx-round-expand">
                  <RoundDetail projectId={projectId} docId={docId} roundId={r.id} />
                </div>
              </MeasuredReveal>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

/** Tek satır durum + tek soluk ayrıntı satırı (gönderen · tarih · sahip · son tarih). */
function StatusBlock({ view }) {
  const { t } = useLang()
  const round = view.currentRound
  const details = []
  if (view.state === 'completed' && view.completedAt)
    details.push(t('bo.panel.completedAt', { date: formatDateTime(view.completedAt) }))
  else if (round?.sentAt)
    details.push(
      t('bo.panel.sentBy', { name: round.sentBy?.name || '—', date: formatDateTime(round.sentAt) }),
    )
  if (view.owner?.name) details.push(t('bo.panel.owner', { name: view.owner.name }))
  return (
    <div className="space-y-0.5" data-testid="doc-approval-status">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          tone={view.state === 'completed' ? 'ok' : view.state === 'open' ? 'accent' : 'neutral'}
        >
          {t(`bo.state.${view.state}`)}
        </Badge>
        {round && <span className="text-ui-text-2">{t('bo.panel.round', { no: round.no })}</span>}
        {view.state === 'open' && round && (
          <span className="font-semibold text-ui-text" data-testid="doc-approval-progress">
            {t('bo.panel.progress', { ok: round.approved, n: round.total })}
          </span>
        )}
        {view.state === 'open' && view.dueAt && (
          <DueTag dueAt={view.dueAt} overdue={view.overdue} testId="doc-approval-due" />
        )}
      </div>
      {details.length > 0 && (
        <p className="text-xs text-ui-text-3" data-testid="doc-approval-details">
          {details.join(' · ')}
        </p>
      )}
    </div>
  )
}

/** Küçük bağlantı düğmesi ("Not ekle", "Not / son tarih ekle", sayı bağlantıları). */
function LinkButton({ onClick, testId, children, strong = false }) {
  return (
    <button
      type="button"
      className={`ui-focus min-h-6 text-left text-[13px] underline-offset-2 hover:underline ${
        strong ? 'font-semibold text-ui-accent-soft-fg' : 'text-ui-text-2'
      }`}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </button>
  )
}

const textareaClass =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 text-[13px]'

export default function DocumentApproval({
  doc,
  integrationPreview = null,
  watch = null,
  onDone,
  onReopen = null,
  onOpenChanges = null,
  itemCount = null,
}) {
  const { t } = useLang()
  const app = useApp()
  const { paused } = useDocumentWindow()
  const { projectId, approvals } = app
  const inRouter = useInRouterContext()
  const [view, setView] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // Onay kaydedildi (true) ya da geri çekildi (false): bildirimdeki imza.
  const [imza, setImza] = useState(null)
  const [permsOpen, setPermsOpen] = useState(false)
  const [reopenOpen, setReopenOpen] = useState(false)
  // Satır içi iş: null | 'changes' | 'withdraw' | 'delegate'
  const [form, setForm] = useState(null)
  const [note, setNote] = useState('')
  const [noteOpen, setNoteOpen] = useState(false)
  const [noteErr, setNoteErr] = useState(false)
  const [due, setDue] = useState('')
  const [reason, setReason] = useState('')
  const [remindOut, setRemindOut] = useState(null)
  const [since, setSince] = useState(null)
  const seq = useRef(0)
  const docIdRef = useRef(doc.id)
  docIdRef.current = doc.id
  const signOff = useSignOff(projectId, doc)
  const auth = useSafeAuth()
  const canSignOff = view?.state === 'completed' && canExportStructured(doc, projectId, auth)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const data = await getApprovalView(projectId, doc.id)
      if (mine !== seq.current) return
      setView(data)
      setLoadError(null)
    } catch (e) {
      if (mine === seq.current) setLoadError(e)
    }
  }, [projectId, doc.id])

  // Başka belgeye geçince sıfırlanır (ilk çizimde değil: ?approval=1 paneli o anda açmış olabilir).
  const shownDoc = useRef(doc.id)
  useEffect(() => {
    if (shownDoc.current === doc.id) return
    shownDoc.current = doc.id
    setView(null)
    setOpen(false)
    setError('')
    setNotice('')
  }, [doc.id])
  useEffect(() => {
    if (!paused) load()
  }, [paused, load, watch, approvals])

  // Durum ya da tur değişince satır içi işler ve eski hatırlatma sonucu sıfırlanır.
  const stateKey = view ? `${view.state}:${view.currentRound?.id || ''}` : ''
  useEffect(() => {
    setForm(null)
    setRemindOut(null)
    setNote('')
    setNoteOpen(false)
    setNoteErr(false)
    setReason('')
    setDue('')
  }, [stateKey])

  // "Onayınızdan beri N değişiklik": yalnız başkalarının değişiklikleri (othersSinceCount).
  const mine = view?.myDecision || null
  const myState = approverState(mine)
  const decided = myState === 'approved' || myState === 'changes'
  const decidedAt = mine?.decidedAt || null
  const canDecide = Boolean(view?.state === 'open' && view?.rights?.canDecide)
  useEffect(() => {
    setSince(null)
    if (paused || !canDecide || decided || !decidedAt) return undefined
    let live = true
    changesSince(projectId, doc.id, decidedAt)
      .then((out) => live && setSince(out?.othersSinceCount ?? null))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [paused, canDecide, decided, decidedAt, projectId, doc.id])

  const openPanel = useCallback(() => setOpen(true), [])

  /** Bir işi çalıştırır; dönen metin bildirim olarak gösterilir. */
  const run = async (job) => {
    const forDoc = doc.id
    setBusy(true)
    setError('')
    setNotice('')
    setImza(null)
    try {
      const msg = await job()
      if (docIdRef.current !== forDoc) return
      if (msg) setNotice(msg)
      await load()
      await app.refresh?.()
      await onDone?.()
    } catch (e) {
      if (docIdRef.current !== forDoc) return
      setError(failText(e, t))
      if (e?.code === 'APPROVAL_ROUND_CHANGED' || e?.code === 'APPROVAL_LIST_CHANGED') await load()
    } finally {
      if (docIdRef.current === forDoc) setBusy(false)
    }
  }

  const param =
    inRouter && !paused ? <ApprovalParam onOpen={openPanel} onOpenChanges={onOpenChanges} /> : null

  if (!view && loadError)
    return (
      <>
        {param}
        <span
          role="alert"
          className="max-w-[16rem] truncate text-xs text-ui-err"
          title={documentApprovalErrorText(loadError, t, String(loadError))}
          data-testid="doc-approval-load-error"
        >
          {documentApprovalErrorText(loadError, t, String(loadError))}
        </span>
      </>
    )
  if (!view) return param

  const rights = view.rights || {}
  const manager = isDocumentManager(rights)
  // Taslakta yalnız belge yöneticisinin işi vardır; okur için gösterilecek durum yoktur.
  if (view.state === 'draft' && !manager && !view.pastRounds?.length) return param

  const round = view.currentRound
  const deciding = canDecide && !decided
  const waitingMe = canDecide && WAITING_STATES.includes(myState)
  const managerDraft = manager && view.state === 'draft'
  const chip =
    view.state === 'completed'
      ? t('bo.chip.completed')
      : view.state === 'open'
        ? waitingMe
          ? t('bo.chip.waitingMe')
          : t('bo.chip.open', { ok: round?.approved ?? 0, n: round?.total ?? 0 })
        : managerDraft
          ? t('bo.chip.draft')
          : t('bo.state.draft')
  const pending = view.pendingChangeCount || 0
  const hiddenPending = Number(view.hiddenPendingCount) || 0
  const allIn = view.state === 'open' && round && round.total > 0 && round.approved === round.total
  const blockers = managerDraft ? sendBlockers(view, itemCount) : []
  const asked = (round?.decisions || []).some((d) => approverState(d) === 'changes')
  const recordLabel = `${doc.code} — ${doc.title}`
  const closeForm = () => {
    setForm(null)
    setNoteErr(false)
  }

  const decide = (decision) => {
    const comment = note.trim()
    if (decision === 'changes' && !comment) {
      setNoteErr(true)
      return
    }
    setNoteErr(false)
    run(async () => {
      const out = await runSignedVote(
        (b) => decideApproval(projectId, doc.id, b),
        { decision, ...(comment ? { comment } : {}) },
        {
          entityType: 'document',
          entityId: doc.id,
          meaning: decision === 'approve' ? 'approve' : 'changes',
          recordLabel,
        },
      )
      setNote('')
      setNoteOpen(false)
      setForm(null)
      if (decision === 'approve') setImza(true)
      return decisionNotice(out?.completion, t, pending)
    })
  }

  const send = () =>
    run(async () => {
      const text = note.trim()
      const out = await runSignedVote(
        (b) => sendForApproval(projectId, doc.id, b),
        { ...(text ? { note: text } : {}), ...(due ? { dueAt: due } : {}) },
        {
          entityType: 'document',
          entityId: doc.id,
          meaning: 'submit',
          meaningLabel: t('bo.sign.send'),
          recordLabel,
        },
      )
      setNote('')
      setDue('')
      setNoteOpen(false)
      const names = (out?.recipients || []).map((r) => r.name).join(', ')
      return names ? t('bo.send.done', { names }) : t('bo.send.doneShort')
    })

  const withdraw = () =>
    run(async () => {
      await runSignedVote(
        (b) => withdrawRound(projectId, doc.id, b),
        { reason: reason.trim() },
        {
          entityType: 'document',
          entityId: doc.id,
          meaning: 'withdraw',
          meaningLabel: t('bo.sign.withdraw'),
          recordLabel,
        },
      )
      setForm(null)
      setReason('')
      setImza(false)
      return t('bo.manage.withdrawn')
    })

  const remind = () =>
    run(async () => {
      setRemindOut(await remindApproval(projectId, doc.id))
      return ''
    })

  // --- Birincil iş (durum başına tek) ve tek ikincil (yalnız onaylayana "Düzeltme iste") ---------
  let primary = null
  let secondary = null
  if (deciding && form !== 'changes') {
    primary = {
      label: t('bo.dec.approve'),
      icon: <IconCheckCircle size={14} />,
      onClick: () => decide('approve'),
      testId: 'doc-approval-approve',
    }
    secondary = {
      label: t('bo.dec.changes'),
      onClick: () => {
        setForm('changes')
        setNoteErr(false)
      },
      testId: 'doc-approval-changes',
    }
  } else if (managerDraft) {
    primary = {
      label: t('bo.send.action'),
      icon: <IconSend size={14} />,
      onClick: send,
      disabled: blockers.length > 0,
      testId: 'doc-approval-send',
    }
  } else if (manager && view.state === 'open' && someoneWaiting(view)) {
    primary = {
      label: t('bo.manage.remind'),
      icon: <IconBell size={14} />,
      onClick: remind,
      testId: 'doc-approval-remind',
    }
  }

  // --- "⋯" menüsü: kalan her iş -----------------------------------------------------------------
  const delegateOk = canDelegate(view, { manager, approvedByMe: myState === 'approved' })
  const menu = [
    canDecide &&
      decided && {
        key: 'undo',
        label: t('bo.dec.undo'),
        testId: 'doc-approval-undo',
        onSelect: () =>
          run(async () => {
            await withdrawDecision(projectId, doc.id)
            setImza(false)
            return t('bo.dec.withdrawn')
          }),
      },
    manager &&
      view.state === 'open' &&
      asked && {
        key: 'resubmit',
        label: t('bo.manage.resubmit'),
        testId: 'doc-approval-resubmit',
        onSelect: () =>
          run(async () => {
            await resubmitApproval(projectId, doc.id, {})
            return t('bo.manage.resubmitted')
          }),
      },
    delegateOk && {
      key: 'delegate',
      label: t(
        manager && !(view.approverIds || []).includes(view.currentUserId)
          ? 'at.del.openLead'
          : 'at.del.open',
      ),
      testId: 'doc-approval-delegate-open',
      onSelect: () => setForm('delegate'),
    },
    manager &&
      view.state === 'open' && {
        key: 'withdraw',
        label: t('bo.manage.withdraw'),
        testId: 'doc-approval-withdraw',
        onSelect: () => setForm('withdraw'),
      },
    rights.canManagePermissions && {
      key: 'permissions',
      label: t('bo.perm.open'),
      testId: 'doc-approval-permissions',
      onSelect: () => setPermsOpen(true),
    },
    manager &&
      view.state === 'completed' && {
        key: 'reopen',
        label: t('bo.reopen.action'),
        testId: 'doc-approval-reopen',
        onSelect: () => {
          setOpen(false)
          if (onReopen) onReopen()
          else setReopenOpen(true)
        },
      },
    canSignOff && {
      key: 'signoff',
      label: t('at.sign.print'),
      testId: 'doc-approval-signoff-print',
      separatorBefore: true,
      onSelect: () => signOff.run('html'),
    },
    canSignOff && {
      key: 'signoff-xlsx',
      label: t('bo.menu.signoffXlsx'),
      testId: 'doc-approval-signoff-xlsx',
      onSelect: () => signOff.run('xlsx'),
    },
  ].filter(Boolean)

  const formOpen = Boolean(form) || noteOpen

  return (
    <>
      {param}
      <Button
        size="sm"
        variant={waitingMe || managerDraft ? 'primary' : 'secondary'}
        onClick={() => setOpen(true)}
        data-testid="doc-approval-button"
        data-state={view.state}
      >
        {managerDraft ? (
          <IconSend size={14} />
        ) : view.state !== 'draft' ? (
          <IconCheckCircle size={14} />
        ) : null}
        {chip}
      </Button>
      <Modal
        persistent
        dirty={formOpen}
        open={open}
        onClose={busy ? () => {} : () => setOpen(false)}
        title={t('bo.panel.title')}
        subtitle={recordLabel}
        maxWidth="max-w-lg"
      >
        <div
          className="space-y-3"
          data-testid="doc-approval"
          data-view={manager ? 'manager' : rights.canDecide ? 'approver' : 'reader'}
        >
          <StatusBlock view={view} />

          <ApproverList view={view} />

          {view.state !== 'completed' && (pending > 0 || hiddenPending > 0) && (
            <div className="space-y-1" data-testid="doc-approval-pending">
              {pending > 0 &&
                (onOpenChanges ? (
                  <LinkButton
                    strong
                    testId="doc-approval-pending-link"
                    onClick={() => {
                      setOpen(false)
                      onOpenChanges()
                    }}
                  >
                    {t('bo.pending.count', { n: pending })}
                  </LinkButton>
                ) : (
                  <p className="text-[13px] text-ui-text-2">
                    {t('bo.pending.count', { n: pending })}
                  </p>
                ))}
              {hiddenPending > 0 && (
                <p className="text-[13px] text-ui-warn" data-testid="doc-approval-hidden-pending">
                  {t('bo.pending.hidden', { n: hiddenPending })}
                </p>
              )}
              {allIn && pending > 0 && (
                <p
                  className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
                  data-testid="doc-approval-blocked-pending"
                >
                  {t('bo.pending.blocks', { n: pending })}
                </p>
              )}
            </div>
          )}

          {canDecide && decided && (
            <div className="text-[13px]" data-testid="doc-approval-mine">
              <p className="font-semibold text-ui-text">
                {myState === 'approved'
                  ? t('bo.dec.youApproved', { date: formatDateTime(decidedAt) })
                  : t('bo.dec.youAsked', { date: formatDateTime(decidedAt) })}
              </p>
              {mine.comment && <p className="text-ui-text-2">“{mine.comment}”</p>}
            </div>
          )}

          {deciding && myState === 'invalidated' && (
            <p
              className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
              data-testid="doc-approval-invalidated"
            >
              {t('bo.dec.invalidated')}
            </p>
          )}
          {deciding &&
            since > 0 &&
            (onOpenChanges ? (
              <LinkButton
                strong
                testId="doc-approval-since"
                onClick={() => {
                  setOpen(false)
                  onOpenChanges({ sinceMyDecision: true })
                }}
              >
                {t(mine?.decision === 'changes' ? 'bo.dec.sinceChanges' : 'bo.dec.since', {
                  n: since,
                })}
              </LinkButton>
            ) : (
              <p className="text-[13px] text-ui-text-2" data-testid="doc-approval-since">
                {t(mine?.decision === 'changes' ? 'bo.dec.sinceChanges' : 'bo.dec.since', {
                  n: since,
                })}
              </p>
            ))}

          {/* Onaylayan: isteğe bağlı not ("Not ekle"); düzeltme isteği notu zorunlu. */}
          {deciding && form !== 'changes' && (
            <div data-testid="doc-approval-decide">
              {noteOpen ? (
                <textarea
                  rows={2}
                  value={note}
                  maxLength={2000}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('bo.dec.noteOptional')}
                  aria-label={t('bo.dec.noteOptional')}
                  data-testid="doc-approval-note"
                  className={textareaClass}
                />
              ) : (
                <LinkButton testId="doc-approval-add-note" onClick={() => setNoteOpen(true)}>
                  {t('bo.dec.addNote')}
                </LinkButton>
              )}
            </div>
          )}
          {deciding && form === 'changes' && (
            <InlineForm
              title={t('bo.dec.changes')}
              onClose={closeForm}
              busy={busy}
              testId="doc-approval-changes-form"
            >
              <textarea
                rows={3}
                value={note}
                maxLength={2000}
                autoFocus
                onChange={(e) => {
                  setNote(e.target.value)
                  if (e.target.value.trim()) setNoteErr(false)
                }}
                placeholder={t('bo.dec.changesNote')}
                aria-label={t('bo.dec.changesNote')}
                aria-invalid={noteErr || undefined}
                data-testid="doc-approval-note"
                className={textareaClass}
              />
              {noteErr && (
                <p
                  role="alert"
                  className="text-[13px] text-ui-err"
                  data-testid="doc-approval-note-required"
                >
                  {t('bo.dec.noteRequired')}
                </p>
              )}
              <Button
                variant="primary"
                className="w-full"
                disabled={busy}
                onClick={() => decide('changes')}
                data-testid="doc-approval-changes-confirm"
              >
                {t('bo.dec.changes')}
              </Button>
            </InlineForm>
          )}

          {/* Yönetici, taslak: engeller tek cümle; not ve son tarih "Not / son tarih ekle" ardında. */}
          {managerDraft && blockers.length > 0 && (
            <p
              className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
              data-testid="doc-approval-blockers"
            >
              {blockers.map((b) => t(b.key, b.vars)).join(' ')}
            </p>
          )}
          {managerDraft &&
            (noteOpen ? (
              <div className="space-y-2" data-testid="doc-approval-send-extras">
                <textarea
                  rows={2}
                  value={note}
                  maxLength={1000}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t('bo.send.note')}
                  aria-label={t('bo.send.note')}
                  data-testid="doc-approval-send-note"
                  className={textareaClass}
                />
                <DueDateField
                  value={due}
                  onChange={setDue}
                  disabled={busy}
                  testId="doc-approval-due-field"
                />
              </div>
            ) : (
              <LinkButton testId="doc-approval-send-extras-open" onClick={() => setNoteOpen(true)}>
                {t('bo.send.extras')}
              </LinkButton>
            ))}

          {remindOut && <RemindResult result={remindOut} approvers={view.approvers} />}

          {form === 'withdraw' && manager && view.state === 'open' && (
            <InlineForm
              title={t('bo.manage.withdraw')}
              onClose={closeForm}
              busy={busy}
              testId="doc-approval-withdraw-form"
            >
              <textarea
                rows={2}
                value={reason}
                maxLength={2000}
                autoFocus
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('bo.manage.withdrawReason')}
                aria-label={t('bo.manage.withdrawReason')}
                data-testid="doc-approval-withdraw-reason"
                className={textareaClass}
              />
              <Button
                variant="primary"
                className="w-full"
                disabled={busy || !reasonOk(reason)}
                onClick={withdraw}
                data-testid="doc-approval-withdraw-confirm"
              >
                {t('bo.manage.withdrawConfirm')}
              </Button>
            </InlineForm>
          )}
          {form === 'delegate' && delegateOk && (
            <DelegateForm
              projectId={projectId}
              doc={doc}
              view={view}
              manager={manager}
              onClose={closeForm}
              onDone={async () => {
                await load()
                await onDone?.()
              }}
            />
          )}

          {error && (
            <p
              role="alert"
              data-testid="doc-approval-error"
              className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
            >
              {error}
            </p>
          )}
          {(notice || signOff.message) && (
            <p
              role="status"
              data-testid="doc-approval-notice"
              className="rounded-md bg-ui-ok-bg px-3 py-2 text-[13px] text-ui-ok"
            >
              {notice && imza !== null && (
                <OutcomeIcon an="imza" state={imza} playOnMount className="mr-1" />
              )}
              {notice || signOff.message}
            </p>
          )}

          {(primary || menu.length > 0) && (
            <div className="ui-dialog-actions" data-testid="doc-approval-actions">
              {primary && (
                <Button
                  variant="primary"
                  className="flex-1"
                  disabled={busy || primary.disabled}
                  onClick={primary.onClick}
                  data-testid={primary.testId}
                >
                  {primary.icon}
                  {primary.label}
                </Button>
              )}
              {secondary && (
                <Button
                  className="flex-1"
                  disabled={busy}
                  onClick={secondary.onClick}
                  data-testid={secondary.testId}
                >
                  {secondary.label}
                </Button>
              )}
              {menu.length > 0 && (
                <span className={primary ? '' : 'ml-auto'}>
                  <Menu
                    label={t('bo.panel.more')}
                    trigger={<IconMore size={16} />}
                    items={menu.map((m) => ({ ...m, disabled: busy }))}
                    buttonProps={{ 'data-testid': 'doc-approval-more' }}
                  />
                </span>
              )}
            </div>
          )}

          {manager && (
            <HandoverHistory delegations={view.delegations} currentUserId={view.currentUserId} />
          )}
          <PastRounds projectId={projectId} docId={doc.id} rounds={view.pastRounds} />
          {integrationPreview}
        </div>
      </Modal>
      {rights.canManagePermissions && (
        <DocumentPermissions
          open={permsOpen}
          projectId={projectId}
          doc={doc}
          roundOpen={view.state === 'open'}
          onClose={() => setPermsOpen(false)}
          onSaved={async () => {
            await load()
            await onDone?.()
          }}
        />
      )}
      {!onReopen && (
        <ReopenDocumentDialog
          open={reopenOpen}
          projectId={projectId}
          doc={doc}
          onClose={() => setReopenOpen(false)}
          onDone={async () => {
            await load()
            await app.refresh?.()
            await onDone?.()
          }}
        />
      )}
    </>
  )
}
