// ============================================================================
//  CoverageVisuals.jsx — Kapsam raporuna bağlanan ısı haritası (tür x durum) ve boşluk mini haritası.
//  Kullanım: <CoverageVisuals cov={computeCoverage(...)} />  — veri traceWiring.js'ten.
// ============================================================================
import { useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { typeLabel } from '../../utils/valueLabels.js'
import CoverageHeatmap from './CoverageHeatmap.jsx'
import GapMiniMap from './GapMiniMap.jsx'
import { coverageHeatData, gapMapItems } from './traceWiring.js'

export default function CoverageVisuals({ cov }) {
  const { t } = useLang()
  const heat = useMemo(() => coverageHeatData(cov, (k) => typeLabel(k, t)), [cov, t])
  const items = useMemo(() => gapMapItems(cov), [cov])
  if (!cov || cov.total === 0) return null
  const cols = [
    { id: 'covered', label: t('cov.covered') },
    { id: 'gap', label: t('cov.uncovered') },
  ]
  return (
    <div className="card grid grid-cols-1 gap-6 p-4 lg:grid-cols-2" data-testid="coverage-visuals">
      <div>
        <h3 className="text-sm font-bold text-ui-text">{t('tm.cov.heatTitle')}</h3>
        <p className="mb-2 mt-1 text-xs text-ui-text-2">{t('tm.cov.heatHint')}</p>
        <CoverageHeatmap rows={heat.rows} cols={cols} cells={heat.cells} className="-ml-1" />
      </div>
      <div>
        <h3 className="text-sm font-bold text-ui-text">{t('tm.cov.gapTitle')}</h3>
        <p className="mb-2 mt-1 text-xs text-ui-text-2">
          {t('tm.cov.gapSummary', { gaps: cov.uncoveredCount, total: cov.total })}
        </p>
        <GapMiniMap items={items} />
      </div>
    </div>
  )
}
