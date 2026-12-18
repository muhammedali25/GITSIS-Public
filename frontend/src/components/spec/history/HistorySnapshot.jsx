import { useCallback, useId, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { getHistoryBaselineItem } from '../../../services/documentHistoryService.js'
import { stripHtml } from '../../../utils/format.js'
import { HistoryMore, HistoryStatus } from './HistoryStatus.jsx'
import useHistoryRequest from './useHistoryRequest.js'

const FROZEN_PAGE_SIZE = 100

function FrozenItem({ projectId, docId, baselineId, row }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const load = useCallback(
    (_offset, signal) => getHistoryBaselineItem(projectId, docId, baselineId, row.entityId, signal),
    [projectId, docId, baselineId, row.entityId],
  )
  const state = useHistoryRequest(open ? load : null)
  const item = state.data?.data?.find((i) => i.entityType === row.entityType)?.data
  return (
    <details className="mt-1 text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ui-focus w-fit cursor-pointer text-ui-accent-soft-fg">
        {t('docHistory.frozenItem')}
      </summary>
      <div className="mt-1">
        <HistoryStatus
          state={state}
          loadingKey="docHistory.loadingItem"
          errorKey="docHistory.itemError"
        />
        {state.data && (
          <p className="[overflow-wrap:anywhere] text-ui-text-2">
            {stripHtml(item?.description) || t('docHistory.emptyItem')}
          </p>
        )}
      </div>
    </details>
  )
}

function SnapshotRow({ row, frozen, projectId, docId, baselineId }) {
  const { t } = useLang()
  const label = row.title || row.heading || (!row.code && t(`spec.kind.${row.kind}`))
  const version = row.itemVersion ?? row.version
  const text = stripHtml(row.description ?? row.body)
  const indent = Math.min(5, Math.max(0, row.depth || 0))
  const number = row.number || row.clauseNo
  return (
    <li
      className="min-w-0 border-b border-ui-line py-2 last:border-b-0"
      style={{ paddingInlineStart: `min(${indent}rem, 14vw)` }}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
        {number && <span className="font-mono text-xs text-ui-text-3">{number}</span>}
        {row.code && (
          <span className="font-mono text-xs font-semibold text-ui-accent-soft-fg">{row.code}</span>
        )}
        {label && <span className="text-sm font-semibold text-ui-text">{label}</span>}
        {version != null && (
          <span className="text-xs text-ui-text-3">{t('docHistory.version', { version })}</span>
        )}
      </div>
      {text && <p className="mt-1 [overflow-wrap:anywhere] text-sm text-ui-text-2">{text}</p>}
      {frozen && row.entityId && (
        <FrozenItem projectId={projectId} docId={docId} baselineId={baselineId} row={row} />
      )}
    </li>
  )
}

export default function HistorySnapshot({ projectId, docId, point, state }) {
  const { t } = useLang()
  const headingId = useId()
  const [visible, setVisible] = useState(FROZEN_PAGE_SIZE)
  const frozen = point.kind === 'baseline'
  const data = state.data
  const rows = frozen ? (data?.outline || []).slice(0, visible) : data?.nodes || []
  const total = frozen ? data?.outline?.length : data?.total
  const hasMore = frozen ? visible < total : data?.nextOffset != null
  const outlineGroups = new Map()
  for (const row of rows) {
    if (!outlineGroups.has(row.documentId)) outlineGroups.set(row.documentId, [])
    outlineGroups.get(row.documentId).push(row)
  }
  const documents = new Map((data?.documents || []).map((doc) => [doc.id, doc]))
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3 sm:p-4"
      data-testid="document-history-snapshot"
    >
      <h3 id={headingId} className="text-sm font-bold">
        {t(frozen ? 'docHistory.frozenOutline' : 'docHistory.outline')}
      </h3>
      <HistoryStatus
        state={state}
        loadingKey="docHistory.loadingSnapshot"
        errorKey="docHistory.snapshotError"
      />
      {data &&
        (rows.length ? (
          [...outlineGroups].map(([id, group]) => {
            const document = documents.get(id)
            return (
              <div key={id ?? docId}>
                {document && (
                  <h4 className="[overflow-wrap:anywhere] text-sm font-bold text-ui-text">
                    {[document.code, document.title].filter(Boolean).join(' · ')}
                  </h4>
                )}
                <ul>
                  {group.map((row) => (
                    <SnapshotRow
                      key={row.nodeId || row.id}
                      row={row}
                      frozen={frozen}
                      projectId={projectId}
                      docId={docId}
                      baselineId={point.baselineId}
                    />
                  ))}
                </ul>
              </div>
            )
          })
        ) : (
          <p className="text-sm text-ui-text-3">{t('docHistory.emptySnapshot')}</p>
        ))}
      {(hasMore || visible > FROZEN_PAGE_SIZE || state.pages > 1) && (
        <HistoryMore
          shown={rows.length}
          total={total}
          active={hasMore && !state.loading && !state.error}
          onMore={frozen ? () => setVisible((n) => n + FROZEN_PAGE_SIZE) : state.more}
        />
      )}
    </section>
  )
}
