import { useLang } from '../../context/LanguageContext.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'

export default function UploadClearanceSelect({
  value,
  onChange,
  levels = CLEARANCE_LEVELS,
  disabled = false,
  testId,
  className = '',
}) {
  const { t } = useLang()
  const options = CLEARANCE_LEVELS.filter((level) => levels.includes(level))
  const selected = options.includes(Number(value)) ? value : ''
  return (
    <select
      value={selected}
      onChange={(e) => onChange(Number(e.target.value))}
      disabled={disabled}
      required
      data-testid={testId}
      className={className}
    >
      {selected === '' && (
        <option value="" disabled>
          {t('classification.choose')}
        </option>
      )}
      {options.map((level) => (
        <option key={level} value={level}>
          {clearanceDisplay(level, t)}
        </option>
      ))}
    </select>
  )
}
