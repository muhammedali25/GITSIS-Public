// ============================================================================
//  DocModeSwitch.jsx — V6 (S10): belge sayfasının üç kipi, her belge tipinde aynı:
//    Yaz    belgeyi bölüm bölüm okuma ve yazma (yerinde düzenleyicili belge görünümü)
//    Tablo  belgenin maddeleri bağlarıyla birlikte tablo (Bağ matrisi, bu belgeye kapsamlı)
//    Geçmiş belgenin eski hâlleri ve baseline'ları
//  Geçişin izin verilip verilmediğine sayfa karar verir (kaydedilmemiş taslak kapısı): engelliyse
//  diğer kipler pasiftir ve nedeni ipucunda yazar. Ok tuşları kipler arasında gezer (radyo grubu).
// ============================================================================
import { useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconEdit, IconHistory, IconMatrix } from '../common/Icons.jsx'

const MODE_ICONS = { write: IconEdit, table: IconMatrix, history: IconHistory }

export const DOC_MODES = Object.freeze(['write', 'table', 'history'])

export default function DocModeSwitch({ value = 'write', onChange, blocked = false }) {
  const { t } = useLang()
  const refs = useRef({})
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
    const i = DOC_MODES.indexOf(value)
    const next = DOC_MODES[(i + step + DOC_MODES.length) % DOC_MODES.length]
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
      className="inline-flex shrink-0 rounded-md border border-ui-field bg-ui-surface p-0.5"
    >
      {DOC_MODES.map((mode) => {
        const on = mode === value
        const Icon = MODE_ICONS[mode]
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
            title={disabled ? t('docPage.mode.blocked') : t(`docPage.mode.${mode}.hint`)}
            onClick={() => choose(mode)}
            data-testid={`doc-mode-${mode}`}
            className={`ui-focus inline-flex h-7 items-center gap-1 rounded px-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
              on
                ? 'bg-ui-accent text-ui-accent-fg'
                : 'text-ui-text-2 hover:bg-ui-surface-2 hover:text-ui-text'
            }`}
          >
            {Icon && <Icon size={13} />}
            {t(`matrix.mode.${mode}`)}
          </button>
        )
      })}
    </div>
  )
}
