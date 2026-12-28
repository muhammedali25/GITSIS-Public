// ============================================================================
//  CrActionBar.jsx — Talep eylem çubuğu. Eylemler YALNIZ sunucunun `allowedActions` listesinden
//  çizilir (12 §5.2): sıradaki adım düğmedir, ötekiler "Diğer işlemler" menüsündedir. Gerekçe zorunlu
//  olanlar gerekçe penceresi ister; kapanış engelleri muafiyet penceresinden yönetilir; hata kodları
//  açık Türkçe mesaja çevrilir. Karar bu çubukta değil, CrDecisionForm içindedir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import ReasonModal from '../common/ReasonModal.jsx'
import Modal from '../common/Modal.jsx'
import { IconArrowLeft, IconMindMap, IconMore, IconRefresh } from '../common/Icons.jsx'
import ContextActions from '../ui/ContextActions.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import {
  deleteChangeRequest,
  runCrImpactAnalysis,
  transitionChangeRequest,
} from '../../services/changeService.js'
import { actionBar, awaitingDecision, crErrorText, isStale, isTransition } from './crUtils.js'
import CloseDialog from './CloseDialog.jsx'

// Menüdeki geri dönüş işlemlerinin simgesi. Ötekilerin simgesini menü bilir.
const ICONS = {
  impact_analysis: IconMindMap,
  return: IconArrowLeft,
  withdraw: IconArrowLeft,
  reopen_analysis: IconRefresh,
  reopen_implementation: IconRefresh,
}

export default function CrActionBar({
  projectId,
  cr,
  onApply,
  onReload,
  onTab,
  onEdit,
  onDeleted,
  onOpenSuspects,
}) {
  const { t } = useLang()
  const [reasonFor, setReasonFor] = useState(null) // { action, reason: true }
  const [closing, setClosing] = useState(false)
  const [pending, setPending] = useState(null) // TARGETS_PENDING hedefleri
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const root = useRef(null)
  const moved = useRef(false)
  // Basılan düğme durumla birlikte kalkabilir: klavye odağı sayfanın başına düşmez.
  useEffect(() => {
    if (!moved.current || reasonFor || closing || busy) return undefined
    moved.current = false
    const timer = setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body)
        root.current?.focus({ preventScroll: true })
    }, 0)
    return () => clearTimeout(timer)
  }, [cr.status, reasonFor, closing, busy])
  const bar = actionBar(cr)
  // Tek düğme sıradaki adımdır. Yapılabilecek tek iş varsa menüye konmaz, o düğme olur.
  const main = bar.find((a) => a.variant === 'primary') || (bar.length === 1 ? bar[0] : null)
  const rest = bar.filter((a) => a !== main)
  const menuItem = (a) => {
    const Icon = ICONS[a.action]
    return {
      key: a.action,
      testId: `cr-action-${a.action}`,
      label: t(`cr.action.${a.action}`),
      icon: Icon && <Icon size={16} />,
      danger: a.variant === 'danger',
      onSelect: () => click(a),
    }
  }
  // Sıradaki adım bu pencerede değil: hedefi doküman sahibinin kaydı tamamlar.
  const waiting =
    ['approved', 'in_implementation'].includes(cr.status) &&
    cr.targets?.some((x) => x.status === 'pending')

  const fail = (err) => {
    if (err?.code === 'TARGETS_PENDING') {
      setPending(err.data?.targets || [])
      return
    }
    setError(crErrorText(err, t))
    if (isStale(err)) onReload?.()
  }
  const transition = async (action, extra = {}) => {
    const view = await transitionChangeRequest(projectId, cr.id, {
      action,
      expectedVersion: cr.version,
      ...extra,
    })
    moved.current = true
    onApply(view)
    return view
  }
  const click = async (a) => {
    if (busy) return
    setError('')
    if (a.action === 'edit') return onEdit()
    if (a.action === 'close' && cr.status === 'verified') return setClosing(true)
    if (a.reason) return setReasonFor(a)
    setBusy(a.action)
    try {
      if (a.action === 'impact_analysis') {
        await runCrImpactAnalysis(projectId, cr.id, {})
        await onReload()
        onTab('impact')
      } else if (isTransition(a.action)) {
        await transition(a.action)
      }
    } catch (err) {
      fail(err)
    } finally {
      setBusy('')
    }
  }
  const confirmReason = async (reason) => {
    const a = reasonFor
    if (a.action === 'delete') {
      await deleteChangeRequest(projectId, cr.id, reason)
      setReasonFor(null)
      onDeleted?.()
      return
    }
    try {
      await transition(a.action, { reason })
    } catch (err) {
      if (err?.code === 'TARGETS_PENDING') {
        setReasonFor(null)
        return fail(err)
      }
      // Yazılan gerekçe pencerede kalır, yeniden denenince güncel sürümle gider.
      if (isStale(err)) onReload?.()
      throw err
    }
    setReasonFor(null)
  }

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-testid="cr-actions"
      className="ui-focus space-y-2 rounded-lg empty:hidden"
    >
      {bar.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {main && (
            <Button
              variant={main.variant}
              loading={busy === main.action}
              onClick={() => click(main)}
              data-testid={`cr-action-${main.action}`}
            >
              {t(`cr.action.${main.action}`)}
            </Button>
          )}
          {rest.length > 0 && (
            <ContextActions
              label={t('cr.more')}
              header={false}
              testId="cr-actions-more"
              className="!w-auto gap-1.5 border border-ui-field bg-ui-surface px-3 text-[13px] font-semibold"
              trigger={
                <>
                  <IconMore size={16} />
                  {t('cr.more')}
                </>
              }
              items={rest.map(menuItem)}
            />
          )}
          {busy === 'impact_analysis' && (
            <span role="status" className="text-xs text-ui-text-2">
              {t('cr.decision.analysing')}
            </span>
          )}
        </div>
      )}
      {bar.length === 0 && !waiting && !awaitingDecision(cr) && (
        <p className="text-[12px] text-ui-text-3" data-testid="cr-no-actions">
          {t('cr.noActions')}
        </p>
      )}
      {waiting && (
        <p className="text-[12px] text-ui-text-3" data-testid="cr-impl-how">
          {t('cr.impl.how')}
        </p>
      )}
      {error && (
        <p
          role="alert"
          data-testid="cr-action-error"
          className="text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      <ReasonModal
        open={Boolean(reasonFor)}
        onClose={() => setReasonFor(null)}
        onConfirm={confirmReason}
        title={reasonFor ? t(`cr.reason.${reasonFor.action}.title`) : ''}
        itemLabel={cr ? `${cr.code} · ${cr.title}` : ''}
        hint={reasonFor ? t(`cr.reason.${reasonFor.action}.hint`) : ''}
        placeholder={t('cr.reason.placeholder')}
        confirmLabel={reasonFor ? t(`cr.action.${reasonFor.action}`) : ''}
        tone={reasonFor?.variant === 'danger' ? 'danger' : 'primary'}
      />
      <CloseDialog
        open={closing}
        cr={cr}
        projectId={projectId}
        onClose={() => setClosing(false)}
        onOpenSuspects={onOpenSuspects}
        onSubmit={async (extra) => {
          await transition('close', extra)
          setClosing(false)
        }}
      />
      <Modal
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        title={t('cr.pending.title')}
        maxWidth="max-w-md"
        footer={
          <>
            <Button
              variant="primary"
              onClick={() => {
                setPending(null)
                onTab('scope')
              }}
              data-testid="cr-pending-scope"
            >
              {t('cr.pending.openScope')}
            </Button>
            <Button onClick={() => setPending(null)} data-testid="cr-pending-close">
              {t('view.close')}
            </Button>
          </>
        }
      >
        <div data-testid="cr-pending-dialog" className="space-y-2">
          <p className="text-sm text-ui-text">{t('cr.err.TARGETS_PENDING')}</p>
          <ul className="list-disc pl-5 text-[13px] text-ui-text-2">
            {(pending || []).map((x) => (
              <li key={x.id}>{x.code}</li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  )
}
