// ============================================================================
//  ApprovalSection.jsx — madde panelinin "Onay" bölümü (07-belge-onayi §5.2).
//  Onay belge düzeyindedir: maddede oy, davet ve onaya gönderme yoktur. Belgedeki madde
//  belgesinin turunu salt okunur gösterir ve belge onayını açar; belgesiz madde belgeye
//  yerleştirilmeye yönlendirilir (ItemApprovalVia). Belgesiz eski maddede kalan işler:
//  önceki kararlar (salt okunur), eski bekleyen daveti geri çekme, kendi eski kararını geri alma
//  ve Proje Yürütücüsü için kilit açma. Durum geçişleri (ItemLifecycle) ve yorumlar burada kalır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge, Button } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { errorText } from '../../utils/errors.js'
import ReasonModal from '../common/ReasonModal.jsx'
import ItemLifecycle from '../workflow/ItemLifecycle.jsx'
import { IconComment, IconReset, IconUnlock } from '../common/Icons.jsx'
import { SealedBadge } from './ApprovalVisuals.jsx'
import ItemApprovalVia, { isDocumentItem } from './ItemApprovalVia.jsx'
import { APPROVAL_STATUS_VIEW, PERSON_VIEW, approvalViewOf, isDenied } from './approvalState.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

// Sunucu maddenin onay yolunu değiştirdiyse (belgeye yerleşti / belgeden çıktı) görünüm yenilenir.
const ROUTE_CODES = new Set([
  'APPROVAL_VIA_DOCUMENT',
  'NOT_IN_DOCUMENT',
  'DOCUMENT_REOPEN_REQUIRED',
])

export default function ApprovalSection({
  entityType,
  row,
  workflow,
  threads = null,
  isProjectLead = false,
  // K1-F10: projede gözetim rolüyle ('yonetici') bulunan kullanıcı (sunucu davet geri çekmeye izin verir).
  isOversight = false,
  onChanged = null,
  onOpenComments = null,
  attrLabel,
}) {
  const { t } = useLang()
  const { getApprovalMatrix, voteApproval, withdrawInvite, unlockApproval } = useApp()
  const [matrix, setMatrix] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [unlocking, setUnlocking] = useState(false)
  const seq = useRef(0)
  const entityId = row.id

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const data = await getApprovalMatrix(entityType, entityId)
      if (mine === seq.current) setMatrix(data)
    } catch (e) {
      if (mine === seq.current) setError(errorText(e, t, String(e)))
    }
  }, [entityType, entityId, getApprovalMatrix, t])

  useEffect(() => {
    setMatrix(null)
    setError('')
    setNotice('')
    setUnlocking(false)
  }, [entityId])
  // Kayıt ya da onay durumu dışarıdan değişince yeniden okunur.
  useEffect(() => {
    load()
  }, [load, row.version, row.approvalStatus, row.locked])

  const run = async (action, done) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      await load()
      await workflow?.reload?.()
      onChanged?.()
      setNotice(done)
    } catch (e) {
      setError(errorText(e, t, String(e)))
      if (ROUTE_CODES.has(e?.code)) await load()
    } finally {
      setBusy(false)
    }
  }

  const view = approvalViewOf({ matrix, workflow: workflow?.data, row })
  const status = APPROVAL_STATUS_VIEW[view.status]
  const inDocument = isDocumentItem(matrix)
  const roundCompleted = matrix?.documentRound?.status === 'completed'

  // Eski oy geri çekme sunucuda hâlâ çalışır (yalnız belgesiz maddede sunulur).
  const withdraw = () =>
    run(() => voteApproval({ entityType, entityId, action: 'withdraw' }), t('ap.done.withdraw'))
  // A6: eski bekleyen daveti geri çek (davet eden, Proje Yürütücüsü ya da Yönetici; kural sunucuda).
  const withdrawInvitation = (userId) =>
    run(() => withdrawInvite({ entityType, entityId, userId }), t('ekf.invite.withdrawn'))
  const mayWithdrawInvite = (person) =>
    Boolean(withdrawInvite) &&
    !view.closed &&
    person.invited &&
    person.decision === 'pending' &&
    (isProjectLead ||
      isOversight ||
      (person.invitedBy && person.invitedBy === matrix?.currentUserId))

  const comments = (threads?.threads || [])
    .flatMap((th) => th.comments || [])
    .filter((c) => !c.deleted).length

  if (!matrix)
    return (
      <div data-testid="approval-section">
        {error ? (
          <p role="alert" data-testid="ap-error" className="text-[13px] text-ui-err">
            {error}
          </p>
        ) : (
          <p role="status" className="text-sm text-ui-text-3">
            {t('eksikD.loading.approval')}
          </p>
        )}
      </div>
    )

  const history = inDocument ? [] : view.people
  const canWithdrawMine = !inDocument && Boolean(view.myDecision) && !view.closed

  return (
    <div className="space-y-3" data-testid="approval-section" data-status={view.status}>
      <p className="flex flex-wrap items-center justify-between gap-2">
        <Badge tone={status.tone} glyph={status.glyph} data-testid="ap-status">
          {t(status.labelKey)}
        </Badge>
        {row.locked && <SealedBadge />}
      </p>

      <ItemApprovalVia matrix={matrix} entityType={entityType} entityId={entityId} />

      {error && (
        <p
          role="alert"
          data-testid="ap-error"
          className="rounded-md bg-ui-err-bg px-2 py-1.5 text-[13px] text-ui-err"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          data-testid="ap-notice"
          className="rounded-md bg-ui-ok-bg px-2 py-1.5 text-[13px] text-ui-ok"
        >
          {notice === t('ap.done.withdraw') && (
            <OutcomeIcon an="imza" state={false} playOnMount className="mr-1" />
          )}
          {notice}
        </p>
      )}

      {history.length > 0 && (
        <div data-testid="ap-people">
          <h4 className="mb-1 text-xs font-semibold text-ui-text-3">{t('bo.item.history')}</h4>
          <ul className="divide-y divide-ui-line">
            {history.map((person) => {
              const look = PERSON_VIEW[person.decision] || PERSON_VIEW.pending
              return (
                <li
                  key={person.voterId}
                  className="flex flex-wrap items-center gap-x-2 py-1.5 text-sm"
                  data-testid={`ap-person-${person.voterId}`}
                  data-decision={person.decision}
                >
                  <span
                    aria-hidden="true"
                    className={`w-4 text-center font-bold ${look.className}`}
                  >
                    {look.glyph}
                  </span>
                  <span className="min-w-0 flex-1 font-medium text-ui-text">{person.name}</span>
                  <span className={`text-xs ${look.className}`}>
                    {person.author ? t('ap.person.author') : t(look.labelKey)}
                  </span>
                  {mayWithdrawInvite(person) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => withdrawInvitation(person.voterId)}
                      aria-label={t('ekf.invite.withdrawAria', { name: person.name })}
                      data-testid={`ap-invite-withdraw-${person.voterId}`}
                      className="ui-focus min-h-6 w-full rounded text-left text-xs font-semibold text-ui-accent-soft-fg underline underline-offset-2 disabled:opacity-50"
                    >
                      {t('ekf.invite.withdraw')}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        {canWithdrawMine && (
          <Button
            variant="ghost"
            className="w-full"
            disabled={busy}
            onClick={withdraw}
            data-testid="ap-withdraw"
          >
            <IconReset size={14} />
            {t('ap.my.withdraw')}
          </Button>
        )}
        <ItemLifecycle
          variant="actions"
          entityType={entityType}
          row={row}
          workflow={workflow}
          attrLabel={attrLabel}
          // Onaya götüren geçiş burada yoktur (onay belgededir); yetkisi olmayan geçiş de gösterilmez.
          include={(tr) => tr.toState?.category !== 'review' && !isDenied(tr)}
          onChanged={() => {
            load()
            onChanged?.()
          }}
        />
        {/* Tamamlanmış belgedeki maddenin kilidi belge yeniden açılarak kalkar (DOCUMENT_REOPEN_REQUIRED). */}
        {row.locked && isProjectLead && !roundCompleted && (
          <Button
            className="w-full"
            disabled={busy}
            onClick={() => setUnlocking(true)}
            data-testid="ap-unlock"
          >
            <IconUnlock size={14} />
            {t('ap.unlock')}
          </Button>
        )}
        {onOpenComments && (
          <Button
            variant="ghost"
            className="w-full"
            onClick={onOpenComments}
            data-testid="ap-open-comments"
          >
            <IconComment size={14} />
            {t('ap.comments.title', { n: comments })} ›
          </Button>
        )}
      </div>

      <ReasonModal
        open={unlocking}
        onClose={() => setUnlocking(false)}
        onConfirm={async (reason) => {
          try {
            await unlockApproval({ entityType, entityId, reason })
          } catch (e) {
            // Hata pencerede gösterilir (ReasonModal); onay yolu değiştiyse görünüm de yenilenir.
            if (ROUTE_CODES.has(e?.code)) load()
            throw e
          }
          setUnlocking(false)
          await load()
          await workflow?.reload?.()
          onChanged?.()
        }}
        title={t('ap.unlock')}
        itemLabel={[row.text_id, row.title].filter(Boolean).join(' — ')}
        hint={t('ap.unlock.hint')}
        placeholder={t('apm.unlockReasonPh')}
        confirmLabel={t('ap.unlock')}
        tone="primary"
      />
    </div>
  )
}
