import { useId } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { changeKey, changeLabel, fieldLabel, sectionTrail } from '../../baselines/baselineUtils.js'
import { ApprovalChange, AttributeChanges, FieldChangeView } from '../../baselines/FieldChanges.jsx'
import { DiagramNotice } from '../../baselines/DiagramComparison.jsx'
import Redline from '../../review/Redline.jsx'
import { Badge } from '../../ui/index.js'
import { HistoryMore, HistoryStatus } from './HistoryStatus.jsx'
import { linkTypeLabel } from '../../../utils/valueLabels.js'
import { changedVersion, isReferenceField, useDeltaMotion } from './versionMotion.jsx'

const CHANGE_TONE = { added: 'ok', removed: 'err', moved: 'info', changed: 'neutral' }
const CHANGE_LABEL = {
  added: 'bl.group.added',
  removed: 'bl.group.removed',
  moved: 'bl.group.moved',
  changed: 'docHistory.changed',
}

function ChangeTitle({ change, label }) {
  const { t } = useLang()
  return (
    <div className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
      <Badge tone={CHANGE_TONE[change]}>{t(CHANGE_LABEL[change])}</Badge>
      <span className="min-w-0 text-sm font-semibold">
        {change === 'added' ? (
          <ins className="gs-diff-piece text-ui-ok underline underline-offset-2">{label}</ins>
        ) : change === 'removed' ? (
          <del className="gs-diff-piece text-ui-err line-through">{label}</del>
        ) : (
          label
        )}
      </span>
    </div>
  )
}

function DayChange({ row }) {
  const { t } = useLang()
  return (
    <li className="space-y-2 rounded-md border border-ui-line p-2">
      <ChangeTitle
        change={row.change}
        label={row.code || row.label || t(`spec.kind.${row.kind}`)}
      />
      <VersionChange row={row} />
      {Object.entries(row.fields || {}).map(([field, diff]) => (
        <div key={field} className="min-w-0 rounded-md bg-ui-surface-2 p-2">
          <p className="mb-1 text-xs font-semibold text-ui-text-3">
            {fieldLabel(field, t, row.entityType)}
          </p>
          <Redline version={!isReferenceField(field)} compact diff={diff} />
          {(field === 'description' || field === 'body') && !diff?.formattingOnly && (
            <DiagramNotice ops={diff?.ops} />
          )}
        </div>
      ))}
    </li>
  )
}

function BaselineChange({ row, projectId }) {
  const { t } = useLang()
  const label = changeLabel(row) || (row.nodeKind && t(`spec.kind.${row.nodeKind}`))
  const trail = sectionTrail(row)
  return (
    <li className="min-w-0 space-y-2 rounded-md border border-ui-line p-2 [overflow-wrap:anywhere]">
      <ChangeTitle change={row.change} label={label} />
      {trail && <p className="font-mono text-xs text-ui-text-3">§ {trail}</p>}
      <VersionChange row={row} />
      {row.kind === 'link' && (
        <p className="text-xs text-ui-text-3">{linkTypeLabel(row.type, t)}</p>
      )}
      {row.fields?.map((field) => (
        <FieldChangeView
          version
          key={field.field}
          fc={field}
          entityType={row.entityType}
          projectId={projectId}
        />
      ))}
      <AttributeChanges version attributes={row.attributes} entityType={row.entityType} />
      <ApprovalChange approval={row.approval} />
    </li>
  )
}

function VersionChange({ row }) {
  const { t } = useLang()
  const { fromVersion: from, toVersion: to } = row
  if (from == null || to == null || from === to) return null
  return (
    <p className="gs-diff-piece text-xs tabular-nums text-ui-text-3">
      {t('docHistory.versionChange', { from, to: '' })}
      {changedVersion(from, to)}
    </p>
  )
}

export default function HistoryComparison({ state, kind, fromLabel, toLabel, projectId }) {
  const { t } = useLang()
  const headingId = useId()
  const data = state.data
  const diffRoot = useDeltaMotion(data, state.pages > 1)
  const rows = data?.changes || []
  return (
    <section
      ref={diffRoot}
      aria-labelledby={headingId}
      className="min-w-0 space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3 sm:p-4"
      data-testid="document-history-comparison"
    >
      <div className="space-y-1 [overflow-wrap:anywhere]">
        <h3 id={headingId} className="text-sm font-bold">
          {t('docHistory.comparison')}
        </h3>
        <p className="text-xs text-ui-text-3">
          {t('docHistory.comparisonDirection', { from: fromLabel, to: toLabel })}
        </p>
        {kind === 'at' && data?.summary && (
          <p className="text-xs text-ui-text-2">
            {data.summary.moved == null
              ? `${t('docHistory.changeCountsNoMoves', data.summary)} · ${t('docHistory.movesUnknown')}`
              : t('docHistory.changeCounts', data.summary)}
          </p>
        )}
        {(data?.from?.partial || data?.to?.partial) && (
          <p className="text-xs text-ui-text-2">{t('bl.cmp.partialHint')}</p>
        )}
      </div>
      <HistoryStatus
        state={state}
        loadingKey="docHistory.loadingComparison"
        errorKey="docHistory.compareError"
      />
      {data &&
        (rows.length ? (
          <ul className="space-y-2">
            {kind === 'baseline'
              ? rows.map((row) => (
                  <BaselineChange key={changeKey(row)} row={row} projectId={projectId} />
                ))
              : rows.map((row) => <DayChange key={row.nodeId} row={row} />)}
          </ul>
        ) : (
          !data.officeContent && (
            <p role="status" className="text-sm text-ui-text-3">
              {t('docHistory.emptyDiff')}
            </p>
          )
        ))}
      {(data?.nextOffset != null || state.pages > 1) && (
        <HistoryMore
          shown={rows.length}
          total={data.total}
          active={data.nextOffset != null && !state.loading && !state.error}
          onMore={state.more}
        />
      )}
    </section>
  )
}
