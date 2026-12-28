import { tadSummary } from '../../components/spec/tadText.js'
import { displayField } from './whatIfFields.js'
import { referenceLabel, refsIn } from './whatIfStructureModel.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { linkTypeLabel, typeLabel } from '../../utils/valueLabels.js'

export default function WhatIfStructureSummary({ operation: op, targets, localRows, t }) {
  const { t: translate } = useLang()
  const typeName = op.kind?.startsWith('link_') ? linkTypeLabel : typeLabel
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="font-medium">{t[`structure.${op.kind}`]}</p>
      {op.kind === 'add' && <p>{op.fields?.title}</p>}
      {op.kind === 'edit' &&
        (op.field === 'steps' && Array.isArray(op.proposedValue) ? (
          <ol className="list-inside list-decimal text-sm">
            {op.proposedValue.map((step, index) => (
              <li key={index}>
                {tadSummary(step.action)} · {tadSummary(step.expected)}
              </li>
            ))}
          </ol>
        ) : (
          <p className="whitespace-pre-wrap">{displayField(op.field, op.proposedValue, t)}</p>
        ))}
      {refsIn(op).map(([slot, ref]) => (
        <p key={slot} className="text-sm">
          {t[`ref.${slot}`]} · {referenceLabel(ref, targets, localRows, t)}
        </p>
      ))}
      {op.parts?.length > 0 && (
        <ul className="list-inside list-disc text-sm">
          {op.parts.map((part) => (
            <li key={part.localKey}>{part.title}</li>
          ))}
        </ul>
      )}
      {op.type && <p className="text-sm">{typeName(op.type, translate)}</p>}
      {op.kind === 'delete' && op.childPolicy && (
        <p className="text-sm">{t[`delete.${op.childPolicy}`]}</p>
      )}
      {op.kind === 'reparent' && op.parent === null && <p className="text-sm">{t.moveToRoot}</p>}
      {op.kind === 'delete' && op.childPolicy === 'reparent' && !op.newParent && (
        <p className="text-sm">{op.newParent === null ? t.moveToRoot : t.inheritParent}</p>
      )}
    </div>
  )
}
