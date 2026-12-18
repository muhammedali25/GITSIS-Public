// TraceVisualsBody.jsx — TraceVisualsSection'ın tembel yüklenen gövdesi (LinkGraph + LinkSankey).
import { useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import LinkGraph, { LinkStateLegend } from './LinkGraph.jsx'
import LinkSankey from './LinkSankey.jsx'
import { graphDataFrom, sankeyFlowsFrom } from './traceWiring.js'

export default function TraceVisualsBody({ requirements = [], links = [], testCases = [] }) {
  const { t } = useLang()
  const graph = useMemo(
    () => graphDataFrom(requirements, links, testCases),
    [requirements, links, testCases],
  )
  const flows = useMemo(() => sankeyFlowsFrom(requirements, links), [requirements, links])
  if (!graph.links.length) {
    return <p className="text-[13px] text-ui-text-3">{t('tm.trace.empty')}</p>
  }
  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-1 text-sm font-bold text-ui-text">{t('tm.trace.graphTitle')}</h3>
        {graph.total > graph.shown && (
          <p className="mb-2 text-xs text-ui-text-3" data-testid="trace-graph-limit">
            {t('tm.trace.limit', { n: graph.shown, total: graph.total })}
          </p>
        )}
        <div className="overflow-x-auto">
          <LinkGraph nodes={graph.nodes} links={graph.links} />
        </div>
        <LinkStateLegend className="mt-2" />
      </div>
      <div>
        <h3 className="mb-1 text-sm font-bold text-ui-text">{t('tm.trace.sankeyTitle')}</h3>
        <LinkSankey flows={flows} />
      </div>
    </div>
  )
}
