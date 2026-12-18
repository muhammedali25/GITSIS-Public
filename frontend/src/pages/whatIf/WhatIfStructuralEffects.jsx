import { frozenRefLabel, isVisibleNode } from './whatIfAnalysisData.js'
import { planRefKey } from './whatIfStructureModel.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { linkTypeLabel } from '../../utils/valueLabels.js'

function NodeEffect({ node, visible, t }) {
  if (!isVisibleNode(node)) return null
  return (
    <div className="min-w-0 break-words">
      <p className="font-medium">{frozenRefLabel(node, visible, t)}</p>
      {Object.hasOwn(node, 'parent') && (
        <p className="text-sm">
          {t['ref.parent']} · {node.parent ? frozenRefLabel(node.parent, visible, t) : t.moveToRoot}
        </p>
      )}
    </div>
  )
}

function SideChanges({ change, type, visible, t }) {
  const { t: translate } = useLang()
  const nodes = (change?.nodes || []).filter(isVisibleNode)
  const links = (change?.links || []).filter(
    (link) => isVisibleNode(link.from) && isVisibleNode(link.to),
  )
  if (!nodes.length && !links.length) return null
  return (
    <div className="min-w-0 space-y-1">
      <h5 className="font-medium">{t[type]}</h5>
      <ul className="space-y-1">
        {nodes.map((node) => (
          <li key={planRefKey(node)}>
            <NodeEffect node={node} visible={visible} t={t} />
          </li>
        ))}
        {links.map((link) => (
          <li
            key={JSON.stringify([planRefKey(link.from), planRefKey(link.to), link.type])}
            className="break-words text-sm"
          >
            {frozenRefLabel(link.from, visible, t)} → {frozenRefLabel(link.to, visible, t)} ·{' '}
            {linkTypeLabel(link.type, translate)}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function WhatIfStructuralEffects({ change, visible, t }) {
  const pairs = (change.changed || []).filter(
    (pair) => isVisibleNode(pair.before) && isVisibleNode(pair.after),
  )
  const unfiled = (change.unfiled || []).filter(({ item }) => isVisibleNode(item))
  return (
    <div className="min-w-0 space-y-2">
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <SideChanges change={change.removed} type="removed" visible={visible} t={t} />
        <SideChanges change={change.added} type="added" visible={visible} t={t} />
      </div>
      {pairs.length > 0 && (
        <div className="min-w-0 space-y-1">
          <h5 className="font-medium">{t.changed}</h5>
          <ul className="space-y-1">
            {pairs.map((pair) => (
              <li key={planRefKey(pair.after)} className="grid min-w-0 gap-2 sm:grid-cols-2">
                {['before', 'after'].map((phase) => (
                  <div key={phase} className="min-w-0">
                    <p className="text-xs text-ui-text-2">{t[phase]}</p>
                    <NodeEffect node={pair[phase]} visible={visible} t={t} />
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {unfiled.length > 0 && (
        <div className="min-w-0 space-y-1">
          <h5 className="font-medium">{t.unfiled}</h5>
          <ul className="space-y-1">
            {unfiled.map(({ nodeId, item }) => (
              <li key={JSON.stringify([nodeId, planRefKey(item)])} className="break-words text-sm">
                {frozenRefLabel(item, visible, t)} ·{' '}
                {frozenRefLabel({ entityType: 'documentNode', entityId: nodeId }, visible, t)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
