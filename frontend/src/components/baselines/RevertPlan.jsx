// ============================================================================
//  RevertPlan.jsx — Toplu dönüş / belge geri yükleme önizlemesinin ortak parçaları: dönecek maddeler
//  (alan farkı ile), dönülemeyenler (gerekçesiyle) ve değişmeyenlerin sayısı (11 §6.4).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import { AttributeChanges, FieldChangeView } from './FieldChanges.jsx'
import { formatDateTime } from '../../utils/format.js'
import { fieldLabel } from './baselineUtils.js'

export const reasonText = (reason, t) => {
  const k = `bl.revert.reason.${reason}`
  const v = t(k)
  return v === k ? reason : v
}

export function WillChangeList({ rows }) {
  const { t } = useLang()
  const [open, setOpen] = useState(null)
  if (!rows?.length) return null
  return (
    <ul
      className="divide-y divide-ui-line rounded-md border border-ui-line"
      data-testid="will-change"
    >
      {rows.map((r) => {
        const isOpen = open === r.entityId
        return (
          <li
            key={r.entityId}
            data-testid={`will-change-${r.entityId}`}
            className="px-3 py-1.5 text-[13px]"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : r.entityId)}
              className="ui-focus flex w-full flex-wrap items-center gap-2 text-left"
            >
              <span aria-hidden="true">
                <Mark>{isOpen ? '▾' : '▸'}</Mark>
              </span>
              <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{r.code}</span>
              <span className="text-xs text-ui-text-3">
                {t('bl.revert.versions', {
                  cur: r.currentVersion ?? '?',
                  base: r.baselineVersion ?? '?',
                })}
              </span>
              <span className="text-xs text-ui-text-3">
                {t('bl.revert.fieldsN', {
                  n: (r.fields?.length || 0) + (r.attributes?.length || 0),
                })}
              </span>
              {r.notReverted?.length > 0 && (
                <Badge tone="warn" glyph="!">
                  {t('bl.revert.partial', { n: r.notReverted.length })}
                </Badge>
              )}
            </button>
            {isOpen && (
              <div className="mt-1.5 space-y-1.5 pl-5">
                {(r.fields || []).map((f) => (
                  <FieldChangeView key={f.field} fc={f} entityType={r.entityType} />
                ))}
                <AttributeChanges attributes={r.attributes} entityType={r.entityType} />
                {(r.notReverted || []).map((n) => (
                  <p key={n.field} className="text-xs text-ui-warn">
                    ! {fieldLabel(n.field, t, r.entityType)}: {reasonText(n.reason, t)}
                  </p>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function CannotRevertList({ rows }) {
  const { t } = useLang()
  if (!rows?.length) return null
  return (
    <ul
      className="divide-y divide-ui-line rounded-md border border-ui-warn/40 bg-ui-warn-bg"
      data-testid="cannot-revert"
    >
      {rows.map((r, i) => (
        <li
          key={`${r.entityId}-${i}`}
          className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]"
        >
          <span className="font-mono text-xs font-bold">{r.code || r.entityId}</span>
          <span className="text-ui-text-2" data-testid={`cannot-reason-${r.entityId}`}>
            {reasonText(r.reason, t)}
            {r.holder?.expiresAt ? ` (${formatDateTime(r.holder.expiresAt)})` : ''}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function TotalsLine({ totals }) {
  const { t } = useLang()
  if (!totals) return null
  return (
    <p className="text-[13px] text-ui-text-2" data-testid="revert-totals">
      {t('bl.revert.totals', {
        will: totals.willChange ?? 0,
        cannot: totals.cannotRevert ?? 0,
        same: totals.unchanged ?? 0,
      })}
    </p>
  )
}
