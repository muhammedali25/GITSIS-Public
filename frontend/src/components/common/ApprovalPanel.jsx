// ============================================================================
//  ApprovalPanel.jsx — kayıt penceresindeki (ViewModal) "Onay" bloğu.
//  Onay belge düzeyindedir (07-belge-onayi §5.2): maddede oy, davet ve yorum yoktur. Belgedeki
//  madde belgesinin turunu salt okunur gösterir ve belge onayını açar; belgesiz madde belgeye
//  yerleştirilmeye yönlendirilir. Veri GET /approvals/matrix; kaydın onay durumu dışarıdan
//  değişince yeniden okunur.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { errorText } from '../../utils/errors.js'
import ItemApprovalVia from '../approval/ItemApprovalVia.jsx'

export default function ApprovalPanel({ entityType, row }) {
  const { t } = useLang()
  const { getApprovalMatrix } = useApp()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const entityId = row?.id

  const load = useCallback(async () => {
    if (!entityType || !entityId) return
    setError('')
    try {
      setData(await getApprovalMatrix(entityType, entityId))
    } catch (e) {
      setError(errorText(e, t, String(e)))
    }
  }, [entityType, entityId, getApprovalMatrix, t])

  useEffect(() => {
    setData(null)
  }, [entityId])
  useEffect(() => {
    load()
  }, [load, row?.approvalStatus, row?.locked])

  if (!entityType || !row) return null

  return (
    <div className="mb-4 space-y-1.5" data-testid="view-approvals">
      <h4 className="text-xs font-semibold text-ui-text-3">{t('bo.item.title')}</h4>
      {error ? (
        <p role="alert" data-testid="approval-error" className="text-[13px] text-ui-err">
          {error}
        </p>
      ) : data ? (
        <ItemApprovalVia matrix={data} entityType={entityType} entityId={entityId} />
      ) : (
        <p role="status" className="text-sm text-ui-text-3">
          {t('eksikD.loading.approval')}
        </p>
      )}
    </div>
  )
}
