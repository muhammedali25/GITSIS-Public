import { useCallback, useMemo, useRef, useState } from 'react'
import ImpactWave from '../../components/impact/ImpactWave.jsx'
import { Button } from '../../components/ui/index.js'
import { getScenarioAnalysis } from '../../services/whatIfService.js'
import WhatIfComparison from './WhatIfComparison.jsx'
import WhatIfConversion from './WhatIfConversion.jsx'
import WhatIfRequirementBreakdown from './WhatIfRequirementBreakdown.jsx'
import WhatIfStructureSummary from './WhatIfStructureSummary.jsx'
import WhatIfStructuralEffects from './WhatIfStructuralEffects.jsx'
import { isStructural, planRefKey } from './whatIfStructureModel.js'
import {
  EffortResult,
  GroupItem,
  Metrics,
  NodeSummary,
  OperationResult,
  SuspectLinkText,
  isGroupItem,
} from './WhatIfAnalysisDetails.jsx'
import {
  analysisLabel,
  directionLabel,
  groupNames,
  indexNodes,
  isVisibleNode,
  isSuspectLink,
  nodeTitle,
  scenarioWave,
  suspectKey,
} from './whatIfAnalysisData.js'
import { useRead } from './whatIfRequests.js'
import { field, ReadStatus, WorkbenchSection } from './whatIfUi.jsx'

function ImpactDetails({ data, t, visible, ordinal }) {
  const [visibleCount, setVisibleCount] = useState(25)
  const [phase, setPhase] = useState('after')
  const wave = useMemo(() => scenarioWave(data, t, data.structure ? phase : null), [data, phase, t])
  return (
    <>
      {data.structure && (
        <label className="block">
          {t.impactPhase}
          <select
            className={field}
            value={phase}
            onChange={(event) => setPhase(event.target.value)}
          >
            <option value="before">{t.before}</option>
            <option value="after">{t.after}</option>
          </select>
        </label>
      )}
      {(wave.origins.length > 0 || wave.nodes.length > 0 || wave.redacted.total > 0) && (
        <ImpactWave key={phase} data={wave} />
      )}
      {visible.size > 0 ? (
        <div className="min-w-0 space-y-2">
          <h4 className="font-medium">{t.recordedImpacts}</h4>
          <ul className="divide-y divide-ui-line rounded border border-ui-line">
            {[...visible].slice(0, visibleCount).map(([key, node]) => (
              <li key={key} className="min-w-0 p-2">
                <NodeSummary node={node} t={t} ordinal={ordinal} />
                {node.paths?.length > 0 && (
                  <ul className="mt-1 space-y-1 text-sm text-ui-text-2">
                    {node.paths.map((path, index) => (
                      <li key={index} className="break-words">
                        <span className="font-medium">
                          {['before', 'after'].includes(path.phase) && `${t[path.phase]} · `}
                          {directionLabel(path.direction, t)} ·{' '}
                        </span>
                        {path.path
                          ?.map((step) => {
                            const item = isVisibleNode(step) ? visible.get(planRefKey(step)) : null
                            return item ? nodeTitle(item, t) : t.redactedPath
                          })
                          .join(' → ')}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {visible.size > visibleCount && (
            <Button onClick={() => setVisibleCount((count) => count + 25)}>{t.more}</Button>
          )}
        </div>
      ) : (
        <p>{t.noImpacts}</p>
      )}
    </>
  )
}

function AnalysisResult({ record, row, t }) {
  const { data } = record
  const visible = useMemo(() => indexNodes(data.nodes), [data.nodes])
  const ordinal = useMemo(
    () => new Map((data.operations || []).map((op, i) => [op.operationId, i + 1])),
    [data.operations],
  )
  const targets = Object.fromEntries(visible)
  return (
    <section aria-label={t.frozen} className="min-w-0 space-y-3 rounded border border-ui-line p-3">
      <div>
        <h4 className="font-semibold">{analysisLabel(record, t)}</h4>
        <p className="text-sm text-ui-text-2">
          {t.frozenHash} <span className="break-all font-mono">{record.hash}</span>
        </p>
        {record.planVersion !== row.planVersion && <p className="text-sm">{t.frozenOlder}</p>}
      </div>
      <Metrics data={data} t={t} />
      <WhatIfRequirementBreakdown breakdown={data.requirementBreakdown} t={t} />
      <EffortResult effort={data.effort} t={t} detailed />
      {data.redacted?.total > 0 && (
        <p>
          {t.redactedCount} · {data.redacted.total}
        </p>
      )}
      {data.truncated && <p className="text-sm text-ui-warn">{t.analysisTruncated}</p>}
      <ImpactDetails data={data} t={t} visible={visible} ordinal={ordinal} />
      {data.structure?.changes?.length > 0 && (
        <details className="min-w-0 space-y-2 rounded border border-ui-line p-2">
          <summary className="ui-focus cursor-pointer font-medium">{t.structuralEffects}</summary>
          <ol className="space-y-2">
            {data.structure.changes.map((change) => (
              <li
                key={change.operationId}
                className="min-w-0 space-y-1 rounded border border-ui-line p-2"
              >
                <p className="font-medium">
                  {t.operationNumber} {ordinal.get(change.operationId)}
                </p>
                <WhatIfStructuralEffects change={change} visible={visible} t={t} />
              </li>
            ))}
          </ol>
        </details>
      )}
      {data.operations?.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium">{t.operationsResults}</h4>
          <ol className="space-y-1">
            {data.operations.map((op, i) => {
              const target = op.target && visible.get(planRefKey(op.target))
              return (
                <li key={op.operationId} className="rounded border border-ui-line p-2">
                  <OperationResult
                    op={op}
                    t={t}
                    label={`${i + 1}. ${target ? nodeTitle(target, t) : t[op.target?.entityType] || t.itemName}`}
                    structural={
                      isStructural(op) && (
                        <WhatIfStructureSummary
                          operation={op}
                          targets={targets}
                          localRows={visible}
                          t={t}
                        />
                      )
                    }
                  />
                </li>
              )
            })}
          </ol>
        </div>
      )}
      {groupNames.map((key) => {
        const group = data.groups?.[key]
        if (group?.available !== true) return null
        const items = (group.items || []).filter(isGroupItem)
        if (!items.length && !group.redacted) return null
        return (
          <details key={key} className="min-w-0 space-y-1 rounded border border-ui-line p-2">
            <summary className="ui-focus cursor-pointer font-medium">{t[key]}</summary>
            {group.redacted > 0 && (
              <p>
                {t.redactedCount} · {group.redacted}
              </p>
            )}
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.id}>
                  <GroupItem
                    item={item}
                    visible={visible}
                    t={t}
                    documentGroup={key === 'documents'}
                  />
                </li>
              ))}
            </ul>
          </details>
        )
      })}
      {data.suspectLinks?.length > 0 && (
        <details className="min-w-0 space-y-1 rounded border border-ui-line p-2">
          <summary className="ui-focus cursor-pointer font-medium">{t.suspectLinks}</summary>
          <ul className="list-inside list-disc">
            {data.suspectLinks.filter(isSuspectLink).map((link) => (
              <li key={suspectKey(link)} className="break-words">
                <SuspectLinkText link={link} visible={visible} t={t} />
                {' · '}
                {t.operationOrigins}{' '}
                {(link.operationIds || [])
                  .map((id) => ordinal.get(id))
                  .filter(Boolean)
                  .join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function FrozenRecord({ pid, id, row, t, disabled, onConverted }) {
  const [comparing, setComparing] = useState(false)
  const opener = useRef(null)
  const load = useCallback(
    (signal) => getScenarioAnalysis(pid, row.id, id, signal),
    [pid, row.id, id],
  )
  const resource = useRead(load)
  const record = resource.data
  if (!record) return <ReadStatus resource={resource} t={t} />
  if (record.id !== id || record.scenarioId !== row.id || record.hashValid !== true || !record.data)
    return <p role="alert">{t.invalidAnalysis}</p>
  return (
    <>
      <AnalysisResult record={record} row={row} t={t} />
      <div className="flex flex-wrap gap-2">
        <Button ref={opener} aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
          {comparing ? t.closeComparison : t.compare}
        </Button>
        <WhatIfConversion
          pid={pid}
          row={row}
          record={record}
          t={t}
          disabled={disabled}
          onConverted={onConverted}
        />
      </div>
      {comparing && (
        <WhatIfComparison
          pid={pid}
          row={row}
          record={record}
          t={t}
          close={() => {
            setComparing(false)
            opener.current?.focus()
          }}
        />
      )}
    </>
  )
}

export default function WhatIfAnalysisPanel({
  pid,
  row,
  t,
  disabled,
  onRun,
  selected,
  onSelect,
  onConverted,
}) {
  const history = row.analyses || []
  const visibleId = history.some((header) => header.id === selected) ? selected : ''
  return (
    <WorkbenchSection title={t.impactAnalysis} className="border-t border-ui-line pt-3">
      {row.allowedActions?.includes('analyse') && (
        <Button onClick={onRun} disabled={disabled}>
          {t.analyse}
        </Button>
      )}
      {row.allowedActions?.includes('analyse') && !row.operations?.length && (
        <p>{t.analyseEmpty}</p>
      )}
      {history.length === 0 ? (
        <p>{t.noAnalyses}</p>
      ) : (
        <label className="block">
          {t.history}
          <select className={field} value={visibleId} onChange={(e) => onSelect(e.target.value)}>
            <option value="">{t.selectAnalysis}</option>
            {history.map((header) => (
              <option value={header.id} key={header.id}>
                {analysisLabel(header, t)}
              </option>
            ))}
          </select>
        </label>
      )}
      {visibleId && (
        <FrozenRecord
          key={visibleId}
          pid={pid}
          id={visibleId}
          row={row}
          t={t}
          disabled={disabled}
          onConverted={onConverted}
        />
      )}
    </WorkbenchSection>
  )
}
