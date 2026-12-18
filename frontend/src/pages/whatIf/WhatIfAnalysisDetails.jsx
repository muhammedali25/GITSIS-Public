import {
  coefficientKeys,
  directionLabel,
  frozenDocumentLabel,
  frozenRefLabel,
  isVisibleNode,
  metricRows,
  nodeTitle,
  statusLabel,
} from './whatIfAnalysisData.js'
import { displayField, entityKey, fieldLabel } from './whatIfFields.js'
import { planRefKey } from './whatIfStructureModel.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { linkTypeLabel } from '../../utils/valueLabels.js'

export function Metrics({ data, t }) {
  const metrics = metricRows(data)
  if (!metrics.length) return null
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
      {metrics.map(([key, count]) => (
        <div key={key} className="min-w-0 rounded border border-ui-line p-2">
          <dt className="break-words text-xs text-ui-text-2">{t[key]}</dt>
          <dd className="font-semibold tabular-nums">{count}</dd>
        </div>
      ))}
    </dl>
  )
}

export function EffortResult({ effort, t, detailed = false }) {
  if (
    effort?.available !== true ||
    effort.unit !== 'minutes' ||
    !Number.isFinite(effort.estimatedMinutes)
  )
    return null
  const terms = (effort.terms || []).filter((term) => coefficientKeys.includes(term.key))
  return (
    <div className="min-w-0 space-y-1 rounded border border-ui-line p-2 text-sm">
      <p className="font-semibold">
        {t.effort} · {effort.estimatedMinutes} {t.minutes}
      </p>
      <p>
        {t.effortModelVersion} {effort.modelVersion}
      </p>
      {effort.partial && <p className="text-ui-warn">{t.partialEffort}</p>}
      {detailed && (
        <dl className="grid min-w-0 gap-1 sm:grid-cols-2">
          {terms.map((term) => (
            <div key={term.key} className="min-w-0 break-words">
              <dt className="text-ui-text-2">{t[term.key]}</dt>
              <dd>
                {term.count} × {term.minutesPerItem} = {term.minutes} {t.minutes}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export function OperationResult({ op, t, label, structural }) {
  return (
    <div className="min-w-0 space-y-1 break-words">
      {structural || (
        <>
          <p className="font-medium">
            {label && `${label} · `}
            {fieldLabel(op.field, t)}
          </p>
          <p className="whitespace-pre-wrap">{displayField(op.field, op.proposedValue, t)}</p>
        </>
      )}
      <p className="text-sm text-ui-text-2">
        {statusLabel(op.status, t)}
        {Number.isInteger(op.target?.baseVersion) &&
          ` · ${t.baseRevision} ${op.target.baseVersion}`}
        {Number.isInteger(op.currentVersion) && ` · ${t.currentRevision} ${op.currentVersion}`}
      </p>
      {op.blockers?.length > 0 && (
        <p className="text-sm text-ui-warn">
          {t.blockers} · {op.blockers.join(', ')}
        </p>
      )}
      {op.needsChangeRequest && <p className="text-sm">{t.changeRequestNeeded}</p>}
    </div>
  )
}

export function NodeSummary({ node, t, ordinal = new Map() }) {
  const positions = (node.operationIds || []).map((id) => ordinal.get(id)).filter(Boolean)
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="font-medium">{nodeTitle(node, t)}</p>
      <p className="text-sm text-ui-text-2">
        {t[node.entityType]} ·{' '}
        {(node.directions || [])
          .map((direction) => directionLabel(direction, t))
          .filter(Boolean)
          .join(' / ')}
      </p>
      {positions.length > 0 && (
        <p className="text-sm">
          {t.operationOrigins} · {positions.join(', ')}
        </p>
      )}
      {node.rerunNeeded && <p className="text-sm text-ui-warn">{t.rerunFlag}</p>}
      {node.approvalsWouldReset > 0 && (
        <p className="text-sm text-ui-warn">
          {t.approvalsToReset} · {node.approvalsWouldReset}
        </p>
      )}
    </div>
  )
}

export const linkSideText = (side, t) => ({ from: t.linkFrom, to: t.linkTo })[side] || side

export function SuspectLinkText({ link, visible, t }) {
  const { t: translate } = useLang()
  return (
    <>
      {link.virtual === true && (
        <span>
          {frozenRefLabel(link.from, visible, t)} → {frozenRefLabel(link.to, visible, t)} ·{' '}
          {linkTypeLabel(link.type, translate)}
          {' · '}
        </span>
      )}
      {(link.sides || []).map((side) => linkSideText(side, t)).join(' / ')}
    </>
  )
}

export const isGroupItem = (item) => !item?.redacted && typeof item?.id === 'string'

export function GroupItem({ item, visible, t, documentGroup = false }) {
  const identity = visible.get(entityKey({ entityType: item.entityType, entityId: item.id }))
  const affected = (item.affected || []).flatMap((ref) => {
    const known = isVisibleNode(ref) && visible.get(planRefKey(ref))
    return known ? [nodeTitle(known, t)] : []
  })
  return (
    <div className="min-w-0 break-words">
      {documentGroup ? (
        <span>{frozenDocumentLabel(item, t)}</span>
      ) : identity ? (
        <span>{nodeTitle(identity, t)}</span>
      ) : (
        <code className="break-all">{item.id}</code>
      )}
      {affected.length > 0 && <p className="text-sm text-ui-text-2">{affected.join(' · ')}</p>}
    </div>
  )
}
