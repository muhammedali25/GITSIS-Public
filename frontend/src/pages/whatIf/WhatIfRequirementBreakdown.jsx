import { frozenDocumentLabel } from './whatIfAnalysisData.js'

const knownLevels = ['user', 'system', 'subsystem', 'other']
const capturedCount = (row) => !row?.redacted && Number.isSafeInteger(row?.count) && row.count > 0

function DistributionTable({ title, rowHeading, rows, empty, t }) {
  if (!rows.length) return <p className="text-sm text-ui-text-2">{empty}</p>
  return (
    <table className="w-full table-fixed text-sm">
      <caption className="mb-1 text-left font-medium">{title}</caption>
      <thead className="border-b border-ui-line text-ui-text-2">
        <tr>
          <th scope="col" className="px-1 py-1 text-left font-medium">
            {rowHeading}
          </th>
          <th scope="col" className="w-24 break-words px-1 py-1 text-right font-medium">
            {t.requirementCount}
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ui-line">
        {rows.map(({ key, label, count }) => (
          <tr key={key}>
            <th scope="row" className="break-words px-1 py-1 text-left font-normal">
              {label}
            </th>
            <td className="px-1 py-1 text-right tabular-nums">{count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function WhatIfRequirementBreakdown({ breakdown, t }) {
  const recorded =
    breakdown?.available === true &&
    Array.isArray(breakdown.byLevel) &&
    Array.isArray(breakdown.byDocument)
  const levels = recorded
    ? breakdown.byLevel
        .filter((row) => capturedCount(row) && typeof row.level === 'string' && row.level)
        .map(({ level, count }) => ({
          key: level,
          label: knownLevels.includes(level) ? t[`requirementLevel.${level}`] : level,
          count,
        }))
    : []
  const documents = recorded
    ? breakdown.byDocument
        .filter((row) => capturedCount(row) && typeof row.documentId === 'string' && row.documentId)
        .map((row) => ({
          key: row.documentId,
          label: frozenDocumentLabel(row, t),
          count: row.count,
        }))
    : []
  return (
    <section
      aria-label={t.requirementBreakdown}
      className="min-w-0 space-y-2 rounded border border-ui-line p-2"
    >
      <h5 className="font-medium">{t.requirementBreakdown}</h5>
      {recorded ? (
        <>
          {breakdown.partial === true && (
            <p className="text-sm text-ui-warn">{t.partialRequirementBreakdown}</p>
          )}
          <div className="grid min-w-0 items-start gap-3 lg:grid-cols-2">
            <DistributionTable
              title={t.requirementsByLevel}
              rowHeading={t.requirementLevel}
              rows={levels}
              empty={t.noRequirementsByLevel}
              t={t}
            />
            <DistributionTable
              title={t.requirementsByDocument}
              rowHeading={t.requirementDocument}
              rows={documents}
              empty={t.noRequirementsByDocument}
              t={t}
            />
          </div>
        </>
      ) : (
        <p className="text-sm text-ui-text-2">{t.requirementBreakdownUnavailable}</p>
      )}
    </section>
  )
}
