import { useId, useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatDate } from '../../utils/format.js'
import { plannedMethodsLabel } from '../../utils/plannedMethods.js'
import { normalizeField, priorityLabel } from '../../utils/valueLabels.js'
import { numberWidth } from './documentModel.js'
import { presentationText } from './writingPresentationModel.js'
import './writingPresentation.css'

/** Sütundaki kutu: madde kartlarıyla aynı kenar, köşe ve iç boşluk. */
export const SPEC_BOX =
  'spec-column rounded-lg bg-ui-surface px-4 pb-1.5 pt-3 text-sm text-ui-text shadow-e1 ring-1 ring-ui-line'

function displayValue(record, key, lang, t) {
  const raw = key === 'priority' ? (record.attributes?.priority ?? record.priority) : record[key]
  if (typeof raw !== 'string' && typeof raw !== 'number') return ''
  const text = String(raw).trim()
  if (!text) return ''
  switch (key) {
    case 'priority':
      return priorityLabel(text, t)
    case 'field':
      return String(normalizeField(text))
    case 'plannedVerificationMethod':
      return plannedMethodsLabel(text, lang, { short: true })
    case 'createdAt':
    case 'updatedAt':
      return Number.isFinite(Date.parse(text)) ? formatDate(text) : ''
    default:
      return ''
  }
}

export function RequirementFields({ record, fields }) {
  const { lang, t } = useLang()
  const { labels } = presentationText(lang)
  if (!record || !fields?.length) return null
  const entries = fields
    .map((key) => ({ key, value: displayValue(record, key, lang, t) }))
    .filter(({ value }) => value)
  if (!entries.length) return null
  return (
    <dl className="writing-fields" style={{ '--field-count': entries.length }}>
      {entries.map(({ key, value }) => (
        <div key={key}>
          <dt className="text-ui-text-3">{labels[key]}</dt>
          <dd className="font-medium tabular-nums text-ui-text-2">
            {key === 'plannedVerificationMethod' ? (
              <abbr title={plannedMethodsLabel(record[key], lang)}>{value}</abbr>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

// The outline already carries the authoritative numbers and order, including collapsed sections.
export function HeadingDirectory({ nodes, onJump, print = false, inPanel = false }) {
  const { lang, t } = useLang()
  const titleId = useId()
  const headings = useMemo(() => nodes?.filter((n) => n.kind === 'heading' && n.id), [nodes])
  if (!headings?.length) return null
  const Frame = print ? 'section' : 'nav'
  return (
    <Frame
      className={print ? 'writing-print-toc' : `writing-toc ${SPEC_BOX}`}
      data-in-panel={inPanel ? '' : undefined}
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className={print ? 'mb-2 font-semibold' : 'mb-1 font-semibold leading-6'}>
        {presentationText(lang).contents}
      </h2>
      <ol>
        {headings.map(({ id, heading, number, depth }) => {
          const headingText = heading?.trim() || t('spec.heading.empty')
          const label = (
            <>
              {number && (
                <span
                  style={print ? undefined : numberWidth(depth)}
                  className={print ? 'font-semibold tabular-nums' : 'tabular-nums text-ui-text-2'}
                >
                  {number}
                </span>
              )}
              <span>{headingText}</span>
            </>
          )
          return (
            <li
              key={id}
              style={{ paddingInlineStart: `${Math.min(5, Math.max(0, depth || 0))}em` }}
            >
              {print ? (
                <div className="writing-toc-entry">{label}</div>
              ) : (
                <button
                  type="button"
                  aria-label={number ? `${number} ${headingText}` : headingText}
                  className="writing-toc-entry ui-focus rounded-md px-2 py-1.5 text-left text-sm hover:bg-ui-surface-3"
                  onClick={() => onJump(id)}
                >
                  {label}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </Frame>
  )
}
