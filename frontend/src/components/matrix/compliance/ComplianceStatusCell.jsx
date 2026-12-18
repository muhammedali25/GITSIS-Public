// ============================================================================
//  ComplianceStatusCell.jsx — Uyum durumu hücresi ve uyarı rozetleri.
//  Düzenleme izni (edit_compliance) varsa hızlı durum seçicisi; yoksa salt okunur rozet.
//  Seçici değeri hemen `onChange`'e verir; kayıt (iyimser, expectedVersion) çağıran taraftadır.
//  Uyum matrisi sayfası ve Bağ matrisi aynı hücreyi kullanır.
// ============================================================================
import { Badge } from '../../ui/index.js'
import { COMPLIANCE_STATUS_KEYS, COMPLIANCE_TONE } from '../../chain/chainUtils.js'
import { COMPLIANCE_WARN_TONE } from './complianceErrors.js'

export default function ComplianceStatusCell({
  status,
  labelOf,
  canEdit = false,
  disabled = false,
  onChange,
  ariaLabel,
  testId = 'status-select',
}) {
  if (!canEdit)
    return (
      <Badge tone={COMPLIANCE_TONE[status]} data-compliance-status={status}>
        {labelOf(status)}
      </Badge>
    )
  return (
    <select
      value={status}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={(e) => onChange?.(e.target.value)}
      data-testid={testId}
      className="ui-focus h-7 w-full rounded border border-ui-field bg-ui-surface px-1 text-[12px] font-semibold text-ui-text disabled:opacity-60"
    >
      {COMPLIANCE_STATUS_KEYS.map((k) => (
        <option key={k} value={k}>
          {labelOf(k)}
        </option>
      ))}
    </select>
  )
}

/** Uyum uyarı rozetleri (kod + ipucu; durum yalnız renkle verilmez, yazı da vardır). */
export function ComplianceWarnings({ warnings = [], t }) {
  return (
    <div className="flex flex-wrap gap-1">
      {warnings.map((w) => (
        <Badge
          key={w}
          tone={COMPLIANCE_WARN_TONE[w] || 'warn'}
          data-warning={w}
          title={t(`chain.cmp.warn.${w}.hint`)}
        >
          {t(`chain.cmp.warn.${w}`)}
        </Badge>
      ))}
    </div>
  )
}
