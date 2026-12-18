// ============================================================================
//  ItemLifecycle.jsx — Öğe ayrıntısında "Yaşam döngüsü" bölümü (5b, sözleşme 15 §4, §7).
//  * Etkin durum rozeti (onay ve doğrulama rozetlerinden AYRI), tanım adı, düzenleme engeli notu;
//  * `transitions[]` düğmeleri: `allowed = false` pasif + nedeni (blockers) görünür ipucu;
//  * gerekçe zorunluysa ReasonModal, imza zorunluysa mevcut imza istemi (runSignedVote + SignatureHost);
//  * geçiş `expectedVersion` ile gider; 423 ITEM_LOCKED, 409 WORKFLOW_CONDITIONS { unmet },
//    VERSION_CONFLICT, WORKFLOW_STATE_CHANGED ve diğer WORKFLOW_* kodları satır içi gösterilir;
//  * `variant="offer"`: WORKFLOW_LOCKED sonrası kaydetme alanında "önce durumunu değiştirin" çağrısı;
//  * `variant="actions"`: yalnız düğmeler (başlıksız): madde panelinin Onay bölümü ve belge
//    sayfasının "Diğer" sütunu (rozet belge başlığındadır, Ek A.9); `include` ile süzülür, düğme
//    kalmazsa hiçbir şey çizilmez (görev tanımı 27: her iş tek yerde).
//  Onay durumuna giden düğme yoktur: oy akışı onay panelidir.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { Button } from '../ui/index.js'
import { IconCheckCircle, IconRefresh, IconReset, IconSend, IconXCircle } from '../common/Icons.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import WorkflowBadge from './WorkflowBadge.jsx'
import { runSignedVote } from '../../utils/signedVote.js'
import { invalidateStates } from '../../utils/workflowStore.js'
import { transitionItem } from '../../services/workflowService.js'
import { errorText } from '../../utils/errors.js'
import {
  badgeOf,
  blockerSentences,
  stateName,
  transitionBody,
  transitionName,
  unmetSentence,
} from '../../utils/workflow.js'

// Panelde alt alta duran geçiş düğmesinin simgesi: hedef durumun türüne göre.
const TRANSITION_ICONS = {
  draft: IconReset,
  review: IconSend,
  approved: IconCheckCircle,
  obsolete: IconXCircle,
}

// Sunucu yanıtı satır içi gösterilen (diyaloğu kapatan) hata kodları.
const INLINE_CODES = [
  'WORKFLOW_CONDITIONS',
  'ITEM_LOCKED',
  'VERSION_CONFLICT',
  'WORKFLOW_STATE_CHANGED',
  'WORKFLOW_ROLE',
  'WORKFLOW_TRANSITION_UNDEFINED',
  'WORKFLOW_AUTOMATIC_STATE',
  'PERMISSION_DENIED',
]

export function ProblemList({ problem, t, attrLabel }) {
  if (!problem) return null
  const e = problem.error
  const unmet = e?.code === 'WORKFLOW_CONDITIONS' ? e.data?.unmet || [] : []
  return (
    <div
      role="alert"
      data-testid="wf-problem"
      data-code={e?.code || ''}
      className="mt-2 rounded-md border border-ui-warn bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
    >
      <p className="font-semibold">
        {e?.code === 'ITEM_LOCKED'
          ? t('wf.err.ITEM_LOCKED_BY', { name: e.data?.holder?.name || '—' })
          : errorText(e, t, t('wf.transition.failed'))}
      </p>
      {unmet.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5" data-testid="wf-unmet">
          {unmet.map((u, i) => (
            <li key={`${u.kind}-${i}`} data-kind={u.kind}>
              {unmetSentence(u, t, attrLabel)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function ItemLifecycle({
  entityType,
  row,
  workflow,
  onChanged,
  variant = 'section',
  readOnly = false,
  attrLabel,
  include = null,
}) {
  const { t, lang } = useLang()
  const { projectId, refresh } = useApp()
  const [pending, setPending] = useState(null) // { tr } — gerekçe penceresi
  const [busyKey, setBusyKey] = useState(null)
  const [problem, setProblem] = useState(null)
  const [done, setDone] = useState(null)
  const data = workflow?.data
  if (!data) return null
  const state = badgeOf(data.state, lang)

  const run = async (tr, reason) => {
    setBusyKey(tr.key)
    setProblem(null)
    setDone(null)
    try {
      const call = (body) => transitionItem(projectId, entityType, row.id, body)
      await runSignedVote(
        call,
        transitionBody({
          transition: tr.key,
          reason,
          // Belgede düzenleme kilidi / sürüm yoktur (15 Ek A.1): expectedVersion gönderilmez.
          expectedVersion: entityType === 'document' ? undefined : data.version,
        }),
        {
          entityType,
          entityId: row.id,
          meaning: 'approve',
          meaningLabel: t('wf.sign.meaning', { name: transitionName(tr, lang) }),
          title: t('wf.sign.title'),
          recordLabel: [row.text_id, row.title].filter(Boolean).join(' — '),
        },
      )
      invalidateStates(projectId)
      setDone(transitionName(tr.toState || tr, lang))
      await workflow.reload()
      await refresh?.()
      onChanged?.()
      setPending(null)
    } catch (err) {
      if (err?.code === 'SIGNATURE_CANCELLED') {
        setPending(null)
        return
      }
      if (INLINE_CODES.includes(err?.code)) {
        setPending(null)
        setProblem({ error: err })
        await workflow.reload()
        return
      }
      // Gerekçe penceresi açıksa o gösterir (REASON_REQUIRED vb.); yoksa satır içi.
      if (pending) throw err
      setProblem({ error: err })
    } finally {
      setBusyKey(null)
    }
  }

  const onClick = (tr) => {
    if (tr.requiresReason) setPending({ tr })
    else run(tr)
  }

  const shown = (data.transitions || []).filter((tr) => !include || include(tr))
  const buttons = shown.map((tr) => {
    const reasons = tr.allowed ? [] : blockerSentences(tr.blockers, t, attrLabel)
    const disabled = readOnly || !tr.allowed || busyKey != null
    const hintId = `wf-hint-${tr.key}`
    const stacked = variant === 'actions'
    const Icon = TRANSITION_ICONS[tr.toState?.category] || IconRefresh
    return (
      <div
        key={tr.key}
        className={`flex flex-col gap-0.5 ${stacked ? 'items-stretch' : 'items-start'}`}
      >
        <Button
          size={stacked ? 'md' : 'sm'}
          className={stacked ? 'min-h-[36px] w-full' : ''}
          variant={tr.allowed ? 'secondary' : 'ghost'}
          disabled={disabled}
          loading={busyKey === tr.key}
          title={reasons.join(' · ') || undefined}
          aria-describedby={reasons.length ? hintId : undefined}
          onClick={() => onClick(tr)}
          data-testid={`wf-transition-${tr.key}`}
        >
          {stacked && <Icon size={14} />}
          {transitionName(tr, lang)}
          {tr.requiresSignature && (
            <span aria-hidden="true" className="ml-1 text-[10px]" title={t('wf.requiresSignature')}>
              ✎
            </span>
          )}
        </Button>
        {reasons.length > 0 && (
          <span
            id={hintId}
            data-testid={`wf-blocker-${tr.key}`}
            className="max-w-[16rem] text-[11px] leading-snug text-ui-text-3"
          >
            {reasons.join(' · ')}
          </span>
        )}
      </div>
    )
  })

  const body = (
    <>
      {buttons.length > 0 ? (
        <div
          className={
            variant === 'actions' ? 'flex flex-col gap-2' : 'flex flex-wrap items-start gap-2'
          }
          data-testid="wf-transitions"
        >
          {buttons}
        </div>
      ) : (
        <p className="text-[12px] text-ui-text-3" data-testid="wf-no-transitions">
          {t('wf.noTransitions')}
        </p>
      )}
      <ProblemList problem={problem} t={t} attrLabel={attrLabel} />
      {done && (
        <p role="status" data-testid="wf-done" className="mt-2 text-[13px] text-ui-ok">
          {t('wf.transition.done', { state: done })}
        </p>
      )}
      <ReasonModal
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={(reason) => run(pending.tr, reason)}
        title={t('wf.reason.title', { name: pending ? transitionName(pending.tr, lang) : '' })}
        itemLabel={[row.text_id, row.title].filter(Boolean).join(' — ')}
        hint={t('wf.reason.hint', {
          from: stateName(data.state, lang),
          to: pending ? stateName(pending.tr.toState, lang) : '',
        })}
        confirmLabel={t('wf.reason.confirm')}
        tone="primary"
      />
    </>
  )

  if (variant === 'actions') {
    if (!buttons.length && !problem && !done) return null
    return <div data-testid="item-lifecycle">{body}</div>
  }

  if (variant === 'offer')
    return (
      <div
        data-testid="wf-offer"
        className="w-full rounded-md border border-ui-warn bg-ui-warn-bg px-3 py-2 text-[13px]"
      >
        <p className="mb-1.5 font-semibold text-ui-text">{t('wf.locked.offer')}</p>
        {body}
      </div>
    )

  return (
    <section
      className="mb-4 rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2.5"
      data-testid="item-lifecycle"
      aria-label={t('wf.section')}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-ui-text-3">
          {t('wf.section')}
        </span>
        <WorkflowBadge state={state} />
        <span className="text-xs text-ui-text-3" data-testid="wf-workflow-name">
          {data.workflow?.name}
          {data.workflow?.isBuiltin ? ` · ${t('wf.builtin')}` : ''}
        </span>
      </div>
      {data.editBlocked && (
        <p className="mb-1.5 text-[12px] text-ui-text-2" data-testid="wf-edit-blocked">
          {data.locked ? t('wf.editBlocked.approval') : t('wf.editBlocked.state')}
        </p>
      )}
      {body}
    </section>
  )
}
