// ============================================================================
//  DeleteItemDialog.jsx — Kalem silme: etki tek cümlede, gerekçe zorunlu (ReasonModal deseni).
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import { Button, Skeleton } from '../../components/ui/index.js'

export default function DeleteItemDialog({ tree, open, itemId, onClose, onDeleted }) {
  const { t } = useLang()
  const [impact, setImpact] = useState(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const item = itemId ? tree.byId?.get(itemId) : null

  useEffect(() => {
    if (!open || !itemId) return undefined
    let live = true
    setImpact(null)
    setFailed(false)
    Promise.resolve(tree.deleteImpact(itemId))
      .then((r) => {
        if (!live) return
        if (
          [r?.children, r?.requirements, r?.documents].every((n) => Number.isInteger(n) && n >= 0)
        )
          setImpact({ ...r, itemId })
        else setFailed(true)
      })
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemId, retry])

  let warning
  if (failed)
    warning = (
      <div className="flex flex-wrap items-center gap-2">
        <span role="alert">{t('ptp.del.impactFail')}</span>
        <Button size="sm" onClick={() => setRetry((n) => n + 1)}>
          {t('ux262.c.retryImpact')}
        </Button>
      </div>
    )
  else if (!impact)
    warning = (
      <span role="status" aria-label={t('ptp.del.loading')}>
        <Skeleton className="h-4 w-3/4" />
      </span>
    )
  else {
    const n = {
      children: impact.children ?? 0,
      requirements: impact.requirements ?? 0,
      documents: impact.documents ?? 0,
    }
    if (n.children > 0) warning = t('ptp.del.impact', n)
    else if (n.requirements > 0 || n.documents > 0) warning = t('ptp.del.impactLeaf', n)
    else warning = t('ptp.del.impactNone')
  }

  return (
    <ReasonModal
      open={open}
      onClose={onClose}
      title={t('ptp.del.title')}
      itemLabel={item ? [item.partNo, item.name].filter(Boolean).join(' · ') : ''}
      warning={warning}
      hint={
        tree.canArrange
          ? t('lang.code') === 'en'
            ? 'You can restore this branch from Deleted Parts.'
            : 'Bu dalı Silinen parçalar bölümünden geri alabilirsiniz.'
          : t('ptp.del.reasonHint')
      }
      confirmLabel={t('ptp.delete')}
      confirmDisabled={!item || !impact || impact.itemId !== itemId || failed}
      onConfirm={async (reason) => {
        await tree.remove(itemId, reason, { inline: true })
        onDeleted?.(itemId)
        onClose?.()
      }}
    />
  )
}
