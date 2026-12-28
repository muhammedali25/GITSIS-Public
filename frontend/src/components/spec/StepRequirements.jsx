import { useContext, useState } from 'react'
import { recordLabel } from '../../utils/format.js'
import { StepLinks, stepCodes } from './tadSteps.js'
import {
  canToggleTadRequirement,
  findTadRequirements,
  toggleTadRequirement,
  withoutTadCode,
} from './tadRequirements.js'
import { translate } from '../../i18n/translate.js'

export default function StepRequirements({ step, number, en, update }) {
  const ctx = useContext(StepLinks)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(40)
  if (!ctx) return null
  const { entries, changes, onLinks } = ctx
  const codes = stepCodes(step)
  const label = translate('spec.s.addressedRequirements', undefined, en ? 'en' : 'tr')
  const matches = open && entries ? findTadRequirements(entries, query).matches : []
  return (
    <details className="min-w-0 flex-1 text-xs" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary
        aria-label={
          translate('spec.s.step', undefined, en ? 'en' : 'tr') +
          number +
          ' · ' +
          label +
          ' (' +
          codes.size +
          ')'
        }
        className="ui-focus cursor-pointer rounded-lg border border-ui-line bg-ui-surface px-2 py-1.5 font-semibold text-ui-accent-soft-fg"
      >
        {label} · {codes.size}
        {!open && (
          <span className="mt-1 block font-mono font-normal text-ui-text-2 [overflow-wrap:anywhere]">
            {codes.size
              ? [...codes].join(', ')
              : translate('spec.s.selectOptional', undefined, en ? 'en' : 'tr')}
          </span>
        )}
      </summary>
      {open && (
        <div className="mt-2 space-y-1">
          {!entries ? (
            <p>{translate('spec.s.checkRequirementLinksAbove', undefined, en ? 'en' : 'tr')}</p>
          ) : (
            <>
              <input
                className="input w-full"
                type="search"
                aria-label={label}
                placeholder={translate(
                  'spec.s.searchByCodeOrTitleLabel',
                  undefined,
                  en ? 'en' : 'tr',
                )}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setLimit(40)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                  }
                }}
              />
              <div className="max-h-56 overflow-auto">
                {matches.slice(0, limit).map(({ row }) => (
                  <label key={row.id} className="flex items-start gap-2 py-1.5">
                    <input
                      type="checkbox"
                      data-testid={'step-' + number + '-requirement-' + row.id}
                      checked={codes.has(row.text_id)}
                      disabled={!row.linked && !canToggleTadRequirement(row)}
                      onChange={(e) => {
                        const add = e.target.checked
                        if (add) onLinks(toggleTadRequirement(changes, row, true))
                        const old = step.tad_steprefs || ''
                        update(
                          add
                            ? [old, row.text_id].filter(Boolean).join(', ')
                            : withoutTadCode(old, row.text_id)
                                .replace(/^[,;\s]+|[,;\s]+$/g, '')
                                .replace(/[,;]\s*[,;]\s*/g, ', '),
                        )
                      }}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <b>{row.text_id}</b> {recordLabel(row)}
                    </span>
                  </label>
                ))}
                {!matches.length && (
                  <p>{translate('spec.s.noMatchingRequirements', undefined, en ? 'en' : 'tr')}</p>
                )}
                {matches.length > limit && (
                  <button type="button" className="underline" onClick={() => setLimit(limit + 40)}>
                    {translate('spec.s.showMore', undefined, en ? 'en' : 'tr')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </details>
  )
}
