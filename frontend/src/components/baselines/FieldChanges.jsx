// ============================================================================
//  FieldChanges.jsx — Sunucunun alan farklarını (FieldChange[] + öznitelik + onay) kırmızı çizgiyle çizer.
//  Metin alanlarında kelime düzeyi fark (Redline, mevcut bileşen); diğer alanlarda eski → yeni değer.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import Redline from '../review/Redline.jsx'
import { changedValue, isReferenceField } from '../spec/history/versionMotion.jsx'
import DiagramComparison, { DiagramNotice } from './DiagramComparison.jsx'
import { fieldLabel, redlineOf, showFieldValue, showValue } from './baselineUtils.js'

export function FieldChangeView({ fc, entityType, projectId, version = false }) {
  const { t, lang } = useLang()
  // Planlanan yöntem bir kod listesidir: kelime farkı yerine eski → yeni değer okunur biçimde gösterilir.
  const red = fc.field === 'plannedVerificationMethod' ? null : redlineOf(fc)
  const rich = fc.field === 'body' || fc.field === 'description'
  const hasImages = [fc.from, fc.to].some(
    (value) => typeof value === 'string' && value.includes('data-gitsis-diagram='),
  )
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
        version={
          version && !isReferenceField(fc.field) && !Array.isArray(fc.from) && !Array.isArray(fc.to)
        }
        diff={red}
        before={showFieldValue(fc.field, fc.from, t('bl.empty'), lang)}
        after={showFieldValue(fc.field, fc.to, t('bl.empty'), lang)}
        tables={fc.tables}
        tableComparisonIncomplete={fc.tableComparisonIncomplete}
        formattingOnly={fc.formattingOnly}
      />
      {rich &&
        !fc.formattingOnly &&
        (hasImages && projectId ? (
          <DiagramComparison projectId={projectId} from={fc.from} to={fc.to} />
        ) : (
          <DiagramNotice ops={red?.ops} before={fc.from} after={fc.to} />
        ))}
    </div>
  )
}

export function AttributeChanges({ attributes, version = false }) {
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
          <del className="gs-diff-piece rounded-sm bg-ui-err-bg px-0.5 text-ui-err line-through">
            {showValue(a.from, t('bl.empty'), 120)}
          </del>{' '}
          <ins className="gs-diff-piece rounded-sm bg-ui-ok-bg px-0.5 text-ui-ok underline">
            {version && !isReferenceField(a.key) && !Array.isArray(a.from) && !Array.isArray(a.to)
              ? changedValue(
                  showValue(a.from, t('bl.empty'), 120),
                  showValue(a.to, t('bl.empty'), 120),
                )
              : showValue(a.to, t('bl.empty'), 120)}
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
