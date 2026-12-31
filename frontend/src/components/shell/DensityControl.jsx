import { Segments } from '../common/ButtonMotions.jsx'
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

export default function DensityControl({ value, onChange, icons = false }) {
  const { t } = useLang()
  return (
    <Segments
      value={value}
      role="group"
      aria-label={t('shell.density')}
      data-testid="density-control"
      data-icon-density={icons || undefined}
      className="inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5"
    >
      {MODES.map(([key, label], index) => (
        <button
          key={key}
          type="button"
          title={icons ? t(label) : undefined}
          aria-label={icons ? t(label) : undefined}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          data-testid={`density-${key}`}
          className={`ui-focus inline-flex h-7 items-center rounded-md px-2.5 text-xs font-semibold transition-colors ${
            value === key
              ? 'bg-ui-surface text-ui-text shadow-e1'
              : 'text-ui-text-2 hover:text-ui-text'
          }`}
        >
          {icons ? (
            <svg
              viewBox="0 0 18 18"
              width={16}
              height={16}
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            >
              <rect x="2" y="2" width="14" height="14" rx="2" />
              {[[5.5, 9, 12.5], [6.7, 11.3], [9]][index].map((y) => (
                <path key={y} d={`M2 ${y}H16`} />
              ))}
            </svg>
          ) : (
            t(label)
          )}
        </button>
      ))}
    </Segments>
  )
}
