import Mark from './Mark.jsx'
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldLoose } from '../../utils/search.js'
import { SearchInput } from '../ui/Field.jsx'

export default function MultiSelect({ label, value, onChange, options, testId, emptyLabel }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const id = useId()
  const searchable = options.length > 20
  const needle = searchable && foldLoose(query.trim())
  const visible = needle ? options.filter((o) => foldLoose(o.label).includes(needle)) : options
  const selected = Array.isArray(value)
    ? value
    : value === '' || value == null
      ? []
      : [String(value)]
  return (
    <div data-testid={testId} className="space-y-1">
      <button
        type="button"
        className="input flex items-center justify-between text-left"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setQuery('')
          setOpen(!open)
        }}
      >
        <span>
          {selected.length
            ? t('multi.selected', { count: selected.length })
            : emptyLabel || t('filt.allOf', { label })}
        </span>
        <span aria-hidden="true">
          <Mark>▾</Mark>
        </span>
      </button>
      {open && (
        <div
          id={id}
          role="group"
          aria-label={label}
          className="max-h-44 space-y-1 overflow-y-auto rounded border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900"
        >
          {searchable && (
            <SearchInput
              className="sticky top-0"
              aria-label={`${label} — ${t('ux262.c.search')}`}
              placeholder={t('ux262.c.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
              }}
            />
          )}
          {!visible.length && (
            <p role="status" className="text-sm text-ui-text-2">
              {t(options.length ? 'ux262.c.noMatch' : 'ux262.c.empty')}
            </p>
          )}
          {visible.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                value={String(option.value)}
                checked={selected.includes(String(option.value))}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, String(option.value)]
                      : selected.filter((v) => v !== String(option.value)),
                  )
                }
              />
              {option.label}
            </label>
          ))}
        </div>
      )}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((v) => (
            <button
              type="button"
              key={v}
              className="rounded bg-brand-50 px-2 py-1 text-xs text-brand-700 dark:bg-brand-900/30 dark:text-brand-200"
              aria-label={t('multi.remove', {
                value: options.find((o) => String(o.value) === v)?.label || v,
              })}
              onClick={() => onChange(selected.filter((item) => item !== v))}
            >
              {options.find((o) => String(o.value) === v)?.label || v} <Mark>×</Mark>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
