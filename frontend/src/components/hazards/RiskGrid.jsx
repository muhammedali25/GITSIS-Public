// ============================================================================
//  RiskGrid.jsx — Risk matrisi ızgarası (şiddet satırlar × olasılık sütunlar). Üç kullanım:
//    mode="select"  değerlendirme penceresi: hücre seçilir (aria-pressed)
//    mode="count"   matris raporu: hücrede tehlike sayısı, tıklanınca süzme
//    mode="edit"    ayar düzenleyicisi: her hücrede sınıf seçimi (`onCell`)
//    mode="view"    salt görünüm
//  Hücre rengi sınıfın kabul edilebilirliğinden (tema tonu); her hücre sınıf adı + simge taşır.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { TONE_CLASS } from '../ui/index.js'
import { cellKey, classOf, acceptabilityStyle } from '../../utils/hazardUtils.js'

export default function RiskGrid({
  matrix,
  mode = 'view',
  selected = null, // { severity, probability }
  counts = null, // { 'sev|prob': n }
  onSelect = null, // (severity, probability)
  onCell = null, // (severity, probability, classKey) — edit
  disabled = false,
  testId = 'risk-grid',
  caption = null,
}) {
  const { t } = useLang()
  const settings = { matrix }
  const sevs = matrix?.severities || []
  const probs = matrix?.probabilities || []
  return (
    <div className="overflow-x-auto" data-testid={testId}>
      <table className="w-full border-separate border-spacing-1 text-[12px]">
        <caption className="sr-only">{caption || t('hz.grid.caption')}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="px-1 pb-1 text-left align-bottom text-[11px] font-semibold leading-tight text-ui-text-3"
            >
              <span className="block">{t('hz.grid.severity')} ↓</span>
              <span className="block">{t('hz.grid.probability')} →</span>
            </th>
            {probs.map((p) => (
              <th
                key={p.key}
                scope="col"
                title={p.description || undefined}
                className="px-1 pb-1 text-center align-bottom text-[11px] font-semibold leading-tight text-ui-text-2"
              >
                {p.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sevs.map((s) => (
            <tr key={s.key}>
              <th
                scope="row"
                title={s.description || undefined}
                className="whitespace-nowrap px-1 text-left text-[11px] font-semibold text-ui-text-2"
              >
                {s.label}
              </th>
              {probs.map((p) => {
                const k = cellKey(s.key, p.key)
                const cls = classOf(settings, matrix.cells?.[k])
                const st = acceptabilityStyle(cls?.acceptability)
                const isSel = selected?.severity === s.key && selected?.probability === p.key
                const n = counts ? counts[k] || 0 : null
                const tone = `${TONE_CLASS[st.tone] || TONE_CLASS.neutral} ${isSel ? 'ring-2 ring-ui-accent ring-offset-1 ring-offset-ui-surface' : ''}`
                const label = `${s.label} × ${p.label}: ${cls?.label || '?'}${n != null ? ` (${n})` : ''}`
                if (mode === 'edit')
                  return (
                    <td key={p.key} className="p-0">
                      <label
                        className={`flex h-12 min-w-[84px] flex-col items-stretch justify-center rounded px-1 ${tone}`}
                      >
                        <span className="sr-only">{`${s.label} × ${p.label}`}</span>
                        <select
                          value={matrix.cells?.[k] || ''}
                          disabled={disabled}
                          onChange={(e) => onCell?.(s.key, p.key, e.target.value)}
                          data-testid={`cell-${s.key}-${p.key}`}
                          className="ui-focus w-full rounded border border-ui-field/50 bg-ui-surface px-0.5 py-0.5 text-[12px] text-ui-text"
                        >
                          {(matrix.classes || []).map((c) => (
                            <option key={c.key} value={c.key}>
                              {acceptabilityStyle(c.acceptability).glyph} {c.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </td>
                  )
                const interactive = (mode === 'select' || mode === 'count') && onSelect && !disabled
                const inner = (
                  <>
                    {n != null && (
                      <span className="block text-base font-bold tabular-nums leading-none">
                        {n}
                      </span>
                    )}
                    <span className="block text-[11px] font-semibold leading-tight">
                      <span aria-hidden="true">{st.glyph} </span>
                      {cls?.label || '?'}
                    </span>
                  </>
                )
                return (
                  <td key={p.key} className="p-0">
                    {interactive ? (
                      <button
                        type="button"
                        aria-pressed={isSel}
                        aria-label={label}
                        data-testid={`cell-${s.key}-${p.key}`}
                        data-class={cls?.key}
                        data-count={n ?? undefined}
                        onClick={() => onSelect(s.key, p.key)}
                        className={`ui-focus flex h-12 w-full min-w-[84px] flex-col items-center justify-center gap-0.5 rounded px-1 text-center hover:brightness-95 ${tone}`}
                      >
                        {inner}
                      </button>
                    ) : (
                      <div
                        aria-label={label}
                        data-testid={`cell-${s.key}-${p.key}`}
                        data-class={cls?.key}
                        data-count={n ?? undefined}
                        className={`flex h-12 min-w-[84px] flex-col items-center justify-center gap-0.5 rounded px-1 text-center ${tone}`}
                      >
                        {inner}
                      </div>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
