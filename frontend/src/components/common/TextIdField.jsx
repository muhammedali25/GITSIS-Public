import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'

export default function TextIdField({ original, value, onChange }) {
  const { can } = useSafeAuth()
  const { lang } = useLang()
  if (!original || !can('change_text_id')) return null
  const en = lang === 'en'
  const changed = value != null && value.trim() !== original
  return (
    <details className="text-sm" data-testid="change-text-id">
      <summary className="cursor-pointer text-ui-text-2">
        {en ? 'Change ID' : 'ID değiştir'} · {original}
        {changed && <strong> → {value.trim() || (en ? 'ID required' : 'ID gerekli')}</strong>}
      </summary>
      <label className="mt-2 block">
        {en ? 'New ID' : 'Yeni ID'}
        <input
          className="input mt-1 w-full font-mono"
          value={value ?? original}
          onChange={onChange}
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          required
        />
      </label>
      <p className="mt-1 text-xs text-ui-text-2">
        {en
          ? 'Save to apply the new ID. The old ID stays reserved.'
          : 'Yeni ID kaydettiğinizde uygulanır. Eski ID başka bir kayda verilemez.'}
      </p>
    </details>
  )
}
