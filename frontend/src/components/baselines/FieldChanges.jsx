// ============================================================================
//  FieldChanges.jsx — Sunucunun alan farklarını (FieldChange[] + öznitelik + onay) kırmızı çizgiyle çizer.
//  Metin alanlarında kelime düzeyi fark (Redline, mevcut bileşen); diğer alanlarda eski → yeni değer.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import Redline from '../review/Redline.jsx'
import { fieldLabel, redlineOf, showFieldValue, showValue } from './baselineUtils.js'

export function FieldChangeView({ fc, entityType }) {
  const { t, lang } = useLang()
  // Planlanan yöntem bir kod listesidir: kelime farkı yerine eski → yeni değer okunur biçimde gösterilir.
  const red = fc.field === 'plannedVerificationMethod' ? null : redlineOf(fc)
  return (
    <div
      data-testid={`field-change-${fc.field}`}
      className="rounded-md border border-ui-line bg-ui-surface px-2.5 py-1.5"
    >
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
        {fieldLabel(fc.field, t, entityType)}
      </p>
      <Redline
        compact
        diff={red}
        before={showFieldValue(fc.field, fc.from, t('bl.empty'), lang)}
        after={showFieldValue(fc.field, fc.to, t('bl.empty'), lang)}
        tables={fc.tables}
        tableComparisonIncomplete={fc.tableComparisonIncomplete}
        formattingOnly={fc.formattingOnly}
      />
    </div>
  )
}

export function AttributeChanges({ attributes }) {
  const { t } = useLang()
  if (!attributes?.length) return null
  return (
    <ul className="space-y-1" data-testid="attribute-changes">
      {attributes.map((a) => (
        <li
          key={a.key}
          className="rounded-md border border-ui-line bg-ui-surface px-2.5 py-1.5 text-[13px]"
        >
          <span className="mr-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
            {a.label || a.key}
          </span>
          <del className="rounded-sm bg-ui-err-bg px-0.5 text-ui-err line-through">
            {showValue(a.from, t('bl.empty'), 120)}
          </del>{' '}
          <ins className="rounded-sm bg-ui-ok-bg px-0.5 text-ui-ok underline">
            {showValue(a.to, t('bl.empty'), 120)}
          </ins>
        </li>
      ))}
    </ul>
  )
}

export function ApprovalChange({ approval }) {
  const { t } = useLang()
  if (!approval) return null
  const f = approval.from || {}
  const to = approval.to || {}
  const text = (x) => `${x.approvalStatus || '—'}${x.locked ? ` · ${t('bl.change.locked')}` : ''}`
  return (
    <p
      className="rounded-md border border-ui-line bg-ui-surface px-2.5 py-1.5 text-[13px]"
      data-testid="approval-change"
    >
      <span className="mr-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
        {t('bl.group.approval')}
      </span>
      <del className="rounded-sm bg-ui-err-bg px-0.5 text-ui-err line-through">{text(f)}</del>{' '}
      <ins className="rounded-sm bg-ui-ok-bg px-0.5 text-ui-ok underline">{text(to)}</ins>
    </p>
  )
}
