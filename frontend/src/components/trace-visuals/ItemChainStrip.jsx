// ============================================================================
//  ItemChainStrip.jsx — madde ayrıntısında (ViewModal) TİD → SGD → ASGD → test zinciri şeridi.
//  Maddenin kendisi dışında zincirde başka madde yoksa hiçbir şey çizmez (gürültü yok).
// ============================================================================
import { useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import ChainStrip from './ChainStrip.jsx'
import { chainHasContext, chainStepsFor } from './traceWiring.js'

export default function ItemChainStrip({ row, requirements, links, testCases }) {
  const { t } = useLang()
  const steps = useMemo(
    () => (row ? chainStepsFor(row, requirements, links, testCases) : null),
    [row, requirements, links, testCases],
  )
  if (!row || !chainHasContext(steps, row.id)) return null
  return (
    <div className="mb-4" data-testid="view-chain">
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {t('tm.chain.title')}
      </div>
      <ChainStrip steps={steps} />
    </div>
  )
}
