// ============================================================================
//  ViewSwitch.jsx — kalıcı "Belge | Tablo" geçişi (2b-3, K-2). İki yüzeyde de (şartname ve tablo)
//  aynı yerde durur. Erişilebilirlik: role=radiogroup; Sol/Sağ ok tuşları geçiş yapar.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

export default function ViewSwitch({ value, onChange, disabled = false }) {
  const { t } = useLang()
  const opts = ['doc', 'table']
  const move = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const next = value === 'doc' ? 'table' : 'doc'
    onChange(next)
    e.currentTarget.parentElement?.querySelector(`[data-view="${next}"]`)?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label={t('nav2.view.label')}
      data-testid="view-switch"
      className="inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5"
    >
      {opts.map((o) => {
        const on = value === o
        return (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-view={o}
            data-testid={`view-switch-${o}`}
            disabled={disabled}
            onClick={() => !on && onChange(o)}
            onKeyDown={move}
            className={`ui-focus inline-flex h-7 items-center rounded-md px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
              on ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2 hover:text-ui-text'
            }`}
          >
            {t(`nav2.view.${o}`)}
          </button>
        )
      })}
    </div>
  )
}
