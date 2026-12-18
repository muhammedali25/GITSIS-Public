import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '../../components/ui/index.js'
import {
  compareScenarioAnalyses,
  getScenario,
  listScenarios,
} from '../../services/whatIfService.js'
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
  groupNames,
  indexNodes,
  isSuspectLink,
  isVisibleNode,
  suspectKey,
} from './whatIfAnalysisData.js'
import WhatIfStructureSummary from './WhatIfStructureSummary.jsx'
import WhatIfStructuralEffects from './WhatIfStructuralEffects.jsx'
import WhatIfRequirementBreakdown from './WhatIfRequirementBreakdown.jsx'
import { isStructural, planRefKey } from './whatIfStructureModel.js'
import { useRead } from './whatIfRequests.js'
import { field, ReadStatus } from './whatIfUi.jsx'

const displayed = (diff, side) => [
  ...(side === 'before' ? diff?.removed || [] : diff?.added || []).map((item) => ({
    item,
    change: side === 'before' ? 'removed' : 'added',
  })),
  ...(diff?.changed || []).map((pair) => ({ item: pair[side], change: 'changed' })),
]

function DifferenceList({ title, entries, t, renderEntry, identify, availability }) {
  if (!entries.length && availability === undefined) return null
  return (
    <div className="space-y-1">
      <h5 className="font-medium">{title}</h5>
      {availability !== undefined && (
        <p className="text-sm text-ui-text-2">
          {availability ? t.groupAvailable : t.groupUnavailable}
        </p>
      )}
      {entries.length > 0 && (
        <ul className="divide-y divide-ui-line rounded border border-ui-line">
          {entries.map(({ item, change }) => (
            <li key={identify(item)} className="min-w-0 space-y-1 p-2">
              <p className="text-xs font-semibold text-ui-text-2">{t[change]}</p>
              {renderEntry(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CompareSide({ side, diff, scenario, header, original, sameScenario, t }) {
  const nodes = displayed(diff.nodes, side).filter(({ item }) => isVisibleNode(item))
  const operations = displayed(diff.operations, side)
  const links = displayed(diff.suspectLinks, side).filter(({ item }) => isSuspectLink(item))
  const originalNodes = (original.nodes || []).filter(
    (node) => side === 'before' || sameScenario || !node.localKey,
  )
  const visible = indexNodes([...originalNodes, ...nodes.map(({ item }) => item)])
  const targets = Object.fromEntries(visible)
  return (
    <article aria-label={t[side]} className="min-w-0 space-y-2 rounded border border-ui-line p-3">
      <h4 className="break-words font-semibold">
        {t[side]} · {scenario.code} · {scenario.name}
      </h4>
      <p className="text-sm">{analysisLabel(header, t)}</p>
      <p className="text-sm text-ui-text-2">
        {t.frozenHash} <span className="break-all font-mono">{header.hash}</span>
      </p>
      <Metrics data={{ totals: diff.totals?.[side] || original.totals }} t={t} />
      <WhatIfRequirementBreakdown
        breakdown={
          diff.requirementBreakdown?.[side] ??
          (side === 'before' ? original.requirementBreakdown : null)
        }
        t={t}
      />
      <EffortResult effort={diff.effort?.[side] || original.effort} t={t} />
      <DifferenceList
        title={t.recordedImpacts}
        entries={nodes}
        t={t}
        identify={planRefKey}
        renderEntry={(node) => <NodeSummary node={node} t={t} />}
      />
      <DifferenceList
        title={t.operationsResults}
        entries={operations}
        t={t}
        identify={(op) => op.operationId}
        renderEntry={(op) => (
          <OperationResult
            op={op}
            t={t}
            label={t[op.target?.entityType]}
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
        )}
      />
      <DifferenceList
        title={t.structuralEffects}
        entries={displayed(diff.structure, side)}
        t={t}
        identify={(item) => item.operationId}
        renderEntry={(change) => (
          <WhatIfStructuralEffects change={change} visible={visible} t={t} />
        )}
      />
      <DifferenceList
        title={t.suspectLinks}
        entries={links}
        t={t}
        identify={suspectKey}
        renderEntry={(link) => (
          <p className="break-words">
            <SuspectLinkText link={link} visible={visible} t={t} />
          </p>
        )}
      />
      {groupNames.map((key) => (
        <DifferenceList
          key={key}
          title={t[key]}
          availability={diff.groups?.[key]?.availability?.[side]}
          entries={displayed(diff.groups?.[key], side).filter(({ item }) => isGroupItem(item))}
          t={t}
          identify={(item) => item.id}
          renderEntry={(item) => (
            <GroupItem item={item} visible={visible} t={t} documentGroup={key === 'documents'} />
          )}
        />
      ))}
    </article>
  )
}

function ComparisonResult({ pid, row, record, submitted, t }) {
  const load = useCallback(
    (signal) =>
      compareScenarioAnalyses(
        pid,
        { scenarioId: row.id, analysisId: record.id },
        { scenarioId: submitted.scenario.id, analysisId: submitted.header.id },
        signal,
      ),
    [pid, row.id, record.id, submitted],
  )
  const resource = useRead(load)
  const diff = resource.data
  if (!diff) return <ReadStatus resource={resource} t={t} />
  if (
    diff.from?.scenarioId !== row.id ||
    diff.from?.analysisId !== record.id ||
    diff.from.hash !== record.hash ||
    diff.to?.scenarioId !== submitted.scenario.id ||
    diff.to?.analysisId !== submitted.header.id ||
    diff.to.hash !== submitted.header.hash
  )
    return <p role="alert">{t.invalidAnalysis}</p>
  const noDifferences =
    !diff.totals &&
    !diff.effort &&
    !diff.requirementBreakdown?.changed &&
    [
      diff.nodes,
      diff.operations,
      diff.structure,
      diff.suspectLinks,
      ...Object.values(diff.groups || {}),
    ].every(
      (set) =>
        !set?.added?.length && !set?.removed?.length && !set?.changed?.length && !set?.availability,
    )
  return (
    <section aria-label={t.comparison} className="space-y-2">
      {noDifferences && <p>{t.noDifferences}</p>}
      {row.id !== submitted.scenario.id && diff.operations?.added?.length > 0 && (
        <p className="text-sm">{t.differentOrigins}</p>
      )}
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        <CompareSide
          side="before"
          diff={diff}
          scenario={row}
          header={record}
          original={record.data}
          sameScenario={row.id === submitted.scenario.id}
          t={t}
        />
        <CompareSide
          side="after"
          diff={diff}
          scenario={submitted.scenario}
          header={submitted.header}
          original={record.data}
          sameScenario={row.id === submitted.scenario.id}
          t={t}
        />
      </div>
    </section>
  )
}

export default function WhatIfComparison({ pid, row, record, t, close }) {
  const heading = useId()
  const focus = useRef(null)
  const [cursors, setCursors] = useState([null])
  const cursor = cursors.at(-1)
  const [otherId, setOtherId] = useState(row.id)
  const [otherAnalysis, setOtherAnalysis] = useState('')
  const [submitted, setSubmitted] = useState(null)
  const loadScenarios = useCallback((signal) => listScenarios(pid, cursor, signal), [pid, cursor])
  const scenarios = useRead(loadScenarios)
  const loadOther = useCallback((signal) => getScenario(pid, otherId, signal), [pid, otherId])
  const other = useRead(otherId && otherId !== row.id ? loadOther : null)
  const otherScenario = otherId === row.id ? row : other.data?.id === otherId ? other.data : null
  const header = otherScenario?.analyses?.find((analysis) => analysis.id === otherAnalysis)
  const canCompare = Boolean(header && (otherId !== row.id || otherAnalysis !== record.id))
  useEffect(() => {
    focus.current?.focus()
  }, [])

  function changeScenario(id) {
    setOtherId(id)
    setOtherAnalysis('')
    setSubmitted(null)
  }
  function nextPage() {
    changeScenario(row.id)
    setCursors((history) => [...history, scenarios.data.nextCursor])
  }
  function prevPage() {
    changeScenario(row.id)
    setCursors((history) => history.slice(0, -1))
  }

  return (
    <section
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
      className="min-w-0 space-y-3 rounded border border-ui-line p-3"
    >
      <h4 id={heading} ref={focus} tabIndex={-1} className="ui-focus font-semibold">
        {t.comparison}
      </h4>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (canCompare) setSubmitted({ scenario: otherScenario, header })
        }}
        className="space-y-2"
      >
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <label>
            {t.otherScenario}
            <select
              className={field}
              value={otherId}
              onChange={(event) => changeScenario(event.target.value)}
            >
              <option value={row.id}>
                {t.sameScenario} · {row.code}
              </option>
              {scenarios.data?.data
                ?.filter((scenario) => scenario.id !== row.id)
                .map((scenario) => (
                  <option key={scenario.id} value={scenario.id}>
                    {scenario.code} · {scenario.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t.otherAnalysis}
            <select
              className={field}
              value={otherAnalysis}
              disabled={!otherScenario?.analyses?.length}
              onChange={(event) => {
                setOtherAnalysis(event.target.value)
                setSubmitted(null)
              }}
            >
              <option value="">{t.selectAnalysis}</option>
              {otherScenario?.analyses
                ?.filter((analysis) => otherId !== row.id || analysis.id !== record.id)
                .map((analysis) => (
                  <option key={analysis.id} value={analysis.id}>
                    {analysisLabel(analysis, t)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {(cursor || scenarios.data?.nextCursor) && (
          <div className="flex flex-wrap gap-2">
            {cursor && <Button onClick={prevPage}>{t.prev}</Button>}
            {scenarios.data?.nextCursor && <Button onClick={nextPage}>{t.next}</Button>}
          </div>
        )}
        <ReadStatus resource={scenarios} t={t} />
        <ReadStatus resource={other} t={t} />
        {otherScenario && !otherScenario.analyses?.length && <p>{t.noAnalyses}</p>}
        <Button variant="primary" type="submit" disabled={!canCompare}>
          {t.runComparison}
        </Button>
      </form>
      {submitted && (
        <ComparisonResult pid={pid} row={row} record={record} submitted={submitted} t={t} />
      )}
    </section>
  )
}
