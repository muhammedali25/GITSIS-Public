// ============================================================================
//  ComplianceBulkBar.jsx — Seçili müşteri maddelerine toplu durum / sorumlu atama çubuğu.
//  MEVCUT toplu yazma yolu: PATCH /compliance { items } (sunucuda tek işlem, en çok 500 öğe, her öğe
//  kendi expectedVersion'ı ile). Seçim requirementId'ye göre TEKİLLEŞTİRİLİR: zincir görünümünde aynı
//  madde birden çok satırda görünse de bir kez gider. 500'ü aşan seçimde uygulama kapalıdır
//  (işlem atomik olduğundan parçalara bölünmez).
//  Uyum matrisi sayfası ve Bağ matrisi aynı çubuğu kullanır.
// ============================================================================
import { useMemo, useState } from 'react'
import { Button } from '../../ui/index.js'
import * as chain from '../../../services/chainService.js'
import { COMPLIANCE_STATUS_KEYS, chainErrorText } from '../../chain/chainUtils.js'
import {
  COMPLIANCE_BULK_MAX,
  buildComplianceBulkItems,
  uniqueRequirementIds,
} from './complianceErrors.js'
import SearchSelect from '../../common/SearchSelect.jsx'

const SELECT_CLASS =
  'ui-focus h-7 rounded border border-ui-field bg-ui-surface px-1.5 text-[12px] text-ui-text'

export default function ComplianceBulkBar({
  projectId,
  selectedIds,
  versionOf,
  labelOfId,
  members = [],
  labelOf,
  onStart,
  onApplied,
  onError,
  onDeselect,
  t,
}) {
  const [status, setStatus] = useState('')
  const [resp, setResp] = useState('')
  const [busy, setBusy] = useState(false)
  const ids = useMemo(() => uniqueRequirementIds([...(selectedIds || [])]), [selectedIds])
  const tooMany = ids.length > COMPLIANCE_BULK_MAX
  if (ids.length === 0) return null

  const apply = async () => {
    if ((!status && !resp) || tooMany || busy) return
    const items = buildComplianceBulkItems(ids, versionOf, { status, responsibleId: resp })
    setBusy(true)
    onStart?.()
    try {
      const res = await chain.patchComplianceBulk(projectId, items)
      setStatus('')
      setResp('')
      await onApplied?.(res, items)
    } catch (e) {
      const badId = e?.data?.requirementId
      const where = badId && labelOfId?.(badId) ? ` (${labelOfId(badId)})` : ''
      onError?.(`${chainErrorText(e, t)}${where} ${t('chain.cmp.bulkNone')}`, e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid="bulk-bar"
      className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-ui-accent/40 bg-ui-accent-soft px-3 py-1.5"
    >
      <span className="text-[12px] font-bold text-ui-accent-soft-fg">
        {t('chain.cmp.bulk.selected', { n: ids.length })}
      </span>
      <select
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        aria-label={t('chain.cmp.bulk.status')}
        data-testid="bulk-status"
        className={SELECT_CLASS}
      >
        <option value="">{t('chain.cmp.bulk.statusPick')}</option>
        {COMPLIANCE_STATUS_KEYS.map((k) => (
          <option key={k} value={k}>
            {labelOf(k)}
          </option>
        ))}
      </select>
      <SearchSelect
        value={resp}
        onChange={(e) => setResp(e.target.value)}
        aria-label={t('chain.cmp.bulk.responsible')}
        data-testid="bulk-responsible"
        className={SELECT_CLASS}
      >
        <option value="">{t('chain.cmp.bulk.respPick')}</option>
        <option value="__none">{t('chain.cmp.bulk.respNone')}</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name || m.username}
          </option>
        ))}
      </SearchSelect>
      <Button
        size="sm"
        variant="primary"
        disabled={(!status && !resp) || busy || tooMany}
        loading={busy}
        onClick={apply}
        data-testid="bulk-apply"
      >
        {t('chain.cmp.bulk.apply')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDeselect}>
        {t('chain.cmp.bulk.deselect')}
      </Button>
      {tooMany && (
        <span
          role="status"
          data-testid="bulk-too-many"
          className="text-[12px] font-semibold text-ui-warn"
        >
          {t('chain.cmp.bulk.tooMany', { max: COMPLIANCE_BULK_MAX })}
        </span>
      )}
    </div>
  )
}
