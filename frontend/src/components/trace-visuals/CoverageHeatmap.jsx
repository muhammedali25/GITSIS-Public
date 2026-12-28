// ============================================================================
//  CoverageHeatmap.jsx — 13 kapsam ısı haritası (satır = belge/tip, sütun = durum/kova).
//
//  Kullanım:
//    <CoverageHeatmap
//      rows={[{ id:'sys', label:'Sistem' }]}
//      cols={[{ id:'covered', label:'Kapsanmış' }, { id:'gap', label:'Boşluk' }]}
//      cells={{ 'sys:covered': 12, 'sys:gap': 3 }}      // anahtar = `${rowId}:${colId}`
//      onCell={(rowId, colId) => …}                    // isteğe bağlı: hücre düğme olur
//    />
//  Her hücrede sayı yazılır (renk tek başına değil); koyuluk = en büyük sayıya oranla.
// ============================================================================
import { heatLevel, useTv } from './traceVisualUtils.js'
import '../../styles/motion-trace.css'

// Düzeyler 0..4 — dolgu yoğunluğu tema renginin saydamlığıyla verilir.
const ALPHA = [0, 0.14, 0.3, 0.5, 0.75]

export default function CoverageHeatmap({
  rows = [],
  cols = [],
  cells = {},
  onCell,
  tone = 'accent',
  className = '',
}) {
  const t = useTv()
  if (!rows.length || !cols.length) {
    return <p className="text-[13px] text-ui-text-3">{t('tv.heat.empty')}</p>
  }
  const val = (r, c) => Number(cells[`${r}:${c}`]) || 0
  let max = 0
  for (const r of rows) for (const c of cols) max = Math.max(max, val(r.id, c.id))
  return (
    <table
      aria-label={t('tv.heat.label')}
      data-testid="tv-heat"
      className={`border-separate border-spacing-1 text-[12px] ${className}`}
    >
      <thead>
        <tr>
          <th />
          {cols.map((c) => (
            <th key={c.id} scope="col" className="px-1 font-semibold text-ui-text-2">
              {c.label}
            </th>
          ))}
          <th scope="col" className="px-1 font-semibold text-ui-text-3">
            {t('tv.heat.total')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={r.id}>
            <th scope="row" className="pr-2 text-left font-semibold text-ui-text-2">
              {r.label}
            </th>
            {cols.map((c, ci) => {
              const n = val(r.id, c.id)
              const lvl = heatLevel(n, max)
              const label = t('tv.heat.cell', { row: r.label, col: c.label, count: n })
              const style = {
                '--tm-i': ri + ci, // 44: köşegen dalga (sol üstten sağ alta)
                backgroundColor: lvl
                  ? `rgb(var(--ui-${tone}) / calc(${ALPHA[lvl]} * var(--ui-heat-a, 1)))`
                  : undefined,
              }
              const cls =
                'tm-cell-in block min-w-[44px] rounded px-2 py-1.5 text-center font-bold tabular-nums text-ui-text'
              return (
                <td
                  key={c.id}
                  data-level={lvl}
                  data-testid={`tv-heat-${r.id}-${c.id}`}
                  className="p-0"
                >
                  {onCell ? (
                    <button
                      type="button"
                      aria-label={label}
                      onClick={() => onCell(r.id, c.id)}
                      className={`${cls} border border-ui-line`}
                      style={style}
                    >
                      {n}
                    </button>
                  ) : (
                    <span title={label} className={`${cls} border border-ui-line`} style={style}>
                      {n}
                    </span>
                  )}
                </td>
              )
            })}
            <td className="px-1 text-center tabular-nums text-ui-text-3">
              {cols.reduce((a, c) => a + val(r.id, c.id), 0)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
