import { useLang } from '../../context/LanguageContext.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { Select } from '../ui/index.js'

/** Kendi sınıfı verilmezse formdaki öbür alanlarla aynı görünür; `id` ve açıklama bağları alana geçer. */
export default function UploadClearanceSelect({
  value,
  onChange,
  levels = CLEARANCE_LEVELS,
  disabled = false,
  testId,
  className = '',
  ...rest
}) {
  const { t } = useLang()
  const options = CLEARANCE_LEVELS.filter((level) => levels.includes(level))
  const selected = options.includes(Number(value)) ? value : ''
  const Control = className ? 'select' : Select
  return (
    <Control
      {...rest}
      value={selected}
      onChange={(e) => onChange(Number(e.target.value))}
      disabled={disabled}
      required
      data-testid={testId}
      className={className || undefined}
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
    </Control>
  )
}
