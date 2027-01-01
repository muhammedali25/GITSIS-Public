// ============================================================================
//  PasswordInput.jsx — Göster / Gizle düğmeli parola kutusu. Yöneticinin başkasına parola
//  belirlediği pencerelerde kullanılır (giriş ve kendi parolasını değiştirme ekranlarında değil).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

export default function PasswordInput({ shown, onShownChange, ...input }) {
  const { t } = useLang()
  return (
    <div className="relative">
      <input
        {...input}
        type={shown ? 'text' : 'password'}
        className="input pr-24"
        autoComplete="new-password"
        spellCheck={false}
      />
      <button
        type="button"
        className="ui-focus absolute inset-y-0 right-0 inline-flex items-center gap-1 rounded-lg px-3 text-xs font-semibold text-ui-text-2 hover:text-ui-text"
        aria-pressed={shown}
        aria-controls={input.id}
        onClick={() => onShownChange(!shown)}
      >
        <OutcomeIcon an="goz" state={Boolean(shown)} size={14} />
        {t(shown ? 'pw.hide' : 'pw.show')}
      </button>
    </div>
  )
}
