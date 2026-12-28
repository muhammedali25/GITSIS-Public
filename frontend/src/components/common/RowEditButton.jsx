// ============================================================================
//  RowEditButton.jsx — Tablo satırındaki "Düzenle". Simge kullanan temada kalemdir; ipucu ve
//  erişilebilir ad satırı da söyler ("Düzenle: ada.yilmaz"). Öbür temalarda yazılı düğmedir.
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { BAR_ICONS } from './actionIcons.js'

export default function RowEditButton({ label, name, className = '', ...rest }) {
  const { glyphs } = useThemeTraits()
  return (
    <button
      type="button"
      data-icon-only=""
      {...rest}
      aria-label={glyphs ? `${label}: ${name}` : rest['aria-label']}
      className={`btn-secondary ${className}`}
    >
      <BAR_ICONS.edit size={16} />
      {label}
    </button>
  )
}
