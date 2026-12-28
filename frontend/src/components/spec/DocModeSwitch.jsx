// ============================================================================
//  DocModeSwitch.jsx — V6 (S10): belge sayfasının üç kipi, her belge tipinde aynı:
//    Yaz    belgeyi bölüm bölüm okuma ve yazma (yerinde düzenleyicili belge görünümü).
//           İçeriği düzenleyemeyen kişide (`readOnly`) aynı kipin adı "Oku" olur
//    Tablo  belgenin maddeleri bağlarıyla birlikte tablo (Bağ matrisi, bu belgeye kapsamlı)
//    Geçmiş belgenin eski hâlleri ve baseline'ları
//  Dosya olarak yazılan dokümanda Tablo yoktur (`modes`).
//  Geçişin izin verilip verilmediğine sayfa karar verir (kaydedilmemiş taslak kapısı): engelliyse
//  diğer kipler pasiftir ve nedeni ipucunda yazar. Ok tuşları kipler arasında gezer (radyo grubu).
// ============================================================================
import { useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { useWorkTabMotion } from '../shell/shellMotion.js'
import { IconEdit, IconEye, IconHistory, IconMatrix } from '../common/Icons.jsx'
import { SEGMENT } from '../ui/Tabs.jsx'

const MODE_ICONS = { write: IconEdit, table: IconMatrix, history: IconHistory }

export const DOC_MODES = Object.freeze(['write', 'table', 'history'])

export default function DocModeSwitch({
  value = 'write',
  onChange,
  blocked = false,
  readOnly = false,
  modes = DOC_MODES,
}) {
  const { t } = useLang()
  const refs = useRef({})
  const { glass, glyphs } = useThemeTraits()
  const pill = useWorkTabMotion(glass ? value : null)
  const choose = (mode) => {
    if (mode !== value) onChange?.(mode)
  }
  const onKeyDown = (e) => {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (!step) return
    e.preventDefault()
    const i = modes.indexOf(value)
    const next = modes[(i + step + modes.length) % modes.length]
    refs.current[next]?.focus()
    choose(next)
  }
  return (
    <div
      role="radiogroup"
      aria-label={t('docPage.mode.label')}
      data-testid="doc-mode-switch"
      data-gate-free=""
      onKeyDown={onKeyDown}
      className={`${SEGMENT.wrap} shrink-0`}
    >
      {modes.map((mode) => {
        const on = mode === value
        const name = mode === 'write' && readOnly ? 'read' : mode
        const Icon = name === 'read' ? IconEye : MODE_ICONS[mode]
        const disabled = blocked && !on
        return (
          <button
            key={mode}
            ref={(el) => {
              refs.current[mode] = el
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={disabled}
            title={disabled ? t('docPage.mode.blocked') : t(`docPage.mode.${name}.hint`)}
            onClick={() => choose(mode)}
            data-testid={`doc-mode-${mode}`}
            data-icon-only=""
            className={`${SEGMENT.item(on)} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {glyphs && <Icon size={18} />}
            <span>{t(`matrix.mode.${name}`)}</span>
            {on && glass && <span ref={pill} className="gx-work-tab-line" aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
