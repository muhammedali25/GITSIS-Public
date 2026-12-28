import { useId } from 'react'
import { IconChevron } from '../../components/common/Icons.jsx'
import { ROW } from '../../components/common/pageClasses.js'
import { Select } from '../../components/ui/index.js'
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
    <details className="group text-[13px] text-ui-text">
      <summary className={`ui-focus cursor-pointer rounded ${ROW}`}>
        <span className="text-ui-text-2">{t('docClass.label')}</span>
        <span className="flex items-center gap-2 font-semibold">
          {clearanceDisplay(value.defaultLevel, t)}
          <IconChevron
            size={16}
            className="rotate-90 text-ui-text-3 group-open:-rotate-90 motion-safe:transition-transform"
          />
        </span>
      </summary>
      <fieldset className="space-y-3 pb-3" disabled={disabled} aria-describedby={hint}>
        <legend className="pb-2 text-xs text-ui-text-2">{t('docClass.available')}</legend>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2">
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
        <label className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {t('docClass.default')}
          <Select
            className="!w-44"
            value={value.defaultLevel}
            onChange={(e) => onChange({ ...value, defaultLevel: Number(e.target.value) })}
          >
            {value.levels.map((level) => (
              <option key={level} value={level}>
                {clearanceDisplay(level, t)}
              </option>
            ))}
          </Select>
        </label>
        <p className="text-xs text-ui-text-2" id={hint}>
          {t('docClass.hint')}
        </p>
      </fieldset>
    </details>
  )
}
