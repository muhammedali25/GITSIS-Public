import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'

export default function DocumentClassSettings({ value, onChange, disabled }) {
  const { t } = useLang()
  const hint = useId()
  const toggle = (level, checked) => {
    if (level === value.defaultLevel) return
    const levels = CLEARANCE_LEVELS.filter((l) =>
      l === level ? checked : value.levels.includes(l),
    )
    onChange({ ...value, levels })
  }
  return (
    <details className="rounded-lg border border-ui-line px-3 py-2 text-[13px] text-ui-text">
      <summary className="ui-focus cursor-pointer font-medium">
        {t('docClass.label')} — {clearanceDisplay(value.defaultLevel, t)}
      </summary>
      <fieldset className="mt-3 space-y-2" disabled={disabled} aria-describedby={hint}>
        <legend className="text-xs text-ui-text-2">{t('docClass.available')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CLEARANCE_LEVELS.map((level) => (
            <label key={level} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={value.levels.includes(level)}
                disabled={level === value.defaultLevel}
                onChange={(e) => toggle(level, e.target.checked)}
              />
              {clearanceDisplay(level, t)}
            </label>
          ))}
        </div>
        <label className="flex flex-wrap items-center gap-2">
          {t('docClass.default')}
          <select
            className="ui-focus rounded-md border border-ui-field bg-ui-surface px-2 py-1"
            value={value.defaultLevel}
            onChange={(e) => onChange({ ...value, defaultLevel: Number(e.target.value) })}
          >
            {value.levels.map((level) => (
              <option key={level} value={level}>
                {clearanceDisplay(level, t)}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-ui-text-2" id={hint}>
          {t('docClass.hint')}
        </p>
      </fieldset>
    </details>
  )
}
