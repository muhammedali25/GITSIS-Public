// ============================================================================
//  ViewSwitch.jsx — kalıcı "Belge | Tablo" geçişi (2b-3, K-2). İki yüzeyde de (şartname ve tablo)
//  aynı yerde durur. Erişilebilirlik: role=radiogroup; Sol/Sağ ok tuşları geçiş yapar.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { useWorkTabMotion } from '../shell/shellMotion.js'
import { SEGMENT } from '../ui/Tabs.jsx'

export default function ViewSwitch({ value, onChange, disabled = false }) {
  const { t } = useLang()
  const opts = ['doc', 'table']
  const { glass } = useThemeTraits()
  const pill = useWorkTabMotion(glass ? value : null)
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
      className={SEGMENT.wrap}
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
            className={`${SEGMENT.item(on)} disabled:opacity-50`}
          >
            {t(`nav2.view.${o}`)}
            {on && glass && <span ref={pill} className="gx-work-tab-line" aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
