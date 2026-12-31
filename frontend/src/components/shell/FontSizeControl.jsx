import { Segments } from '../common/ButtonMotions.jsx'
// ============================================================================
//  FontSizeControl.jsx — Yazı boyutu: Küçük · Normal · Büyük · Çok büyük (madde 29). Kök yazı boyutu
//  ölçeği olarak uygulanır (ShellPlusHost -> FontScaleApplier), kullanıcı başına saklanır
//  (utils/uiPrefs.js `fontScale`). Yoğunluk denetimiyle aynı görünüm; yanına konur.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { FONT_SCALES, useFontScale } from '../../utils/fontScale.js'

export default function FontSizeControl({ value, onChange }) {
  const { t } = useLang()
  const own = useFontScale()
  const current = value ?? own[0]
  const change = onChange ?? own[1]
  return (
    <Segments
      value={current}
      role="group"
      aria-label={t('font.label')}
      data-testid="font-size-control"
      className="inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5"
    >
      {FONT_SCALES.map(({ key }) => (
        <button
          key={key}
          type="button"
          aria-pressed={current === key}
          onClick={() => change(key)}
          data-testid={`font-${key}`}
          className={`ui-focus inline-flex h-7 items-center rounded-md px-2.5 text-xs font-semibold transition-colors ${
            current === key
              ? 'bg-ui-surface text-ui-text shadow-e1'
              : 'text-ui-text-2 hover:text-ui-text'
          }`}
        >
          {t(`font.${key}`)}
        </button>
      ))}
    </Segments>
  )
}
