// ============================================================================
//  PlannedMethodsField.jsx — "Planlanan doğrulama yöntemi" ÇOKLU seçimi (onay kutusu grubu).
//  Değer her zaman kanonik virgüllü metindir ("T,A"; boş = ''); `onChange(metin)` aynı biçimi verir.
//  Klavye: her kutu sekme sırasındadır, Boşluk seçer / kaldırır. Grup `role="group"` + adla etiketlidir.
//  Yeni bağımlılık yok; yöntem adları sayfanın verdiği `methods` listesinden ([{ key, code, label }]) gelir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import {
  parsePlannedMethods,
  plannedMethodCode,
  plannedMethodOptions,
  togglePlannedMethod,
} from '../../utils/plannedMethods.js'

export default function PlannedMethodsField({
  value,
  onChange,
  methods,
  label,
  labelledBy,
  disabled = false,
  testId = 'planned-methods',
  className = '',
  ...rest
}) {
  const { t, lang } = useLang()
  const options = methods?.length ? methods : plannedMethodOptions(lang)
  const selected = parsePlannedMethods(value)
  const groupProps = labelledBy
    ? { 'aria-labelledby': labelledBy }
    : { 'aria-label': label || t('spec.method.label') }
  return (
    <div
      {...rest}
      role="group"
      {...groupProps}
      title={t('spec.method.multiHint')}
      data-testid={testId}
      data-value={selected.join(',')}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}
    >
      {options.map((m) => {
        const code = m.code || plannedMethodCode(m.key, lang)
        return (
          <label
            key={m.key}
            className="inline-flex items-center gap-1.5 text-[13px] font-normal text-ui-text"
          >
            <input
              type="checkbox"
              className="ui-focus h-3.5 w-3.5"
              checked={selected.includes(m.key)}
              disabled={disabled}
              data-testid={`${testId}-${m.key}`}
              onChange={(e) => onChange(togglePlannedMethod(selected, m.key, e.target.checked))}
            />
            <span>
              <span className="font-mono font-semibold">{code}</span> — {m.label}
            </span>
          </label>
        )
      })}
      {selected.length === 0 && (
        <span className="text-xs text-ui-text-3" data-testid={`${testId}-none`}>
          {t('spec.method.none')}
        </span>
      )}
    </div>
  )
}
