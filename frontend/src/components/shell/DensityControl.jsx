// ============================================================================
//  DensityControl.jsx — Yoğunluk: Sıkı · Normal · Rahat. Tabloda satır yüksekliği
//  (28 / 36 / 48 px + açıklama satırı), tabloda ve belge görünümünde yazı boyutu ve
//  aralıklar (index.css "YAZI OLCEGI"). Seçim kullanıcı başına saklanır (utils/uiPrefs.js).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

const MODES = [
  ['compact', 'shell.density.compact'],
  ['normal', 'shell.density.normal'],
  ['comfortable', 'shell.density.comfortable'],
]

export default function DensityControl({ value, onChange }) {
  const { t } = useLang()
  return (
    <div
      role="group"
      aria-label={t('shell.density')}
      data-testid="density-control"
      className="inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5"
    >
      {MODES.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          data-testid={`density-${key}`}
          className={`ui-focus inline-flex h-7 items-center rounded-md px-2.5 text-xs font-semibold transition-colors ${
            value === key
              ? 'bg-ui-surface text-ui-text shadow-e1'
              : 'text-ui-text-2 hover:text-ui-text'
          }`}
        >
          {t(label)}
        </button>
      ))}
    </div>
  )
}
