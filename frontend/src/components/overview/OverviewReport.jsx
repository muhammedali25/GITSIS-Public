// ============================================================================
//  OverviewReport.jsx — "Proje raporu (PDF)". Genel Bakış verisinin baskı düzeni gövdeye eklenir ve
//  yalnız o basılır (html.ep-printing, styles/editor-plus.css). `data`, prepareOverviewExport
//  yanıtıdır: sayılar, listeler ve gizlilik derecesi aynı kayıtlardan gelir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import {
  formatNumber,
  localDay,
  formatDocumentDateTime,
  formatDocumentDate,
} from '../../utils/format.js'
import { formatPercent } from '../../utils/percent.js'
import { counted } from '../../utils/serverText.js'
import { isCount } from './overviewIssues.js'
import '../../styles/editor-plus.css'

const PRINT_DELAY_MS = 50
const DAY_MS = 86_400_000
// Gün olarak girilen son tarih UTC günün sonunda saklanır. Saatli son tarih yerel güne düşer.
const dueDay = (iso) => (/T23:59:59(\.\d+)?Z$/.test(iso) ? iso.slice(0, 10) : localDay(iso))

/** Son tarihten bugüne geçen gün. Aynı gün 0 döner. */
export const daysLate = (dueAt, today = localDay()) =>
  Math.max(0, Math.round((Date.parse(today) - Date.parse(dueDay(dueAt))) / DAY_MS))

function DocumentTable({ title, rows, columns, empty }) {
  return (
    <section>
      <h2 className="ep-print-h ep-print-h1">
        {title} ({formatNumber(rows.length)})
      </h2>
      {rows.length ? (
        <table>
          <thead>
            <tr>
              {columns.map(([label]) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((doc) => (
              <tr key={doc.id}>
                {columns.map(([label, value]) => (
                  <td key={label}>{value(doc) || '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{empty}</p>
      )}
    </section>
  )
}

export default function OverviewReport({ data, onDone }) {
  const { t, lang } = useLang()
  const engineering = useExpertModule('engineering', data.project.id)
  const [today] = useState(() => localDay())
  const [printedAt] = useState(() => formatDocumentDateTime(new Date().toISOString()))
  const doneRef = useRef(onDone)
  useEffect(() => {
    doneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    const root = document.documentElement
    let timer
    const finish = (failed) => {
      clearTimeout(timer)
      window.removeEventListener('afterprint', finish)
      root.classList.remove('ep-printing')
      doneRef.current(failed === true)
    }
    root.classList.add('ep-printing')
    window.addEventListener('afterprint', finish)
    timer = setTimeout(() => {
      try {
        window.print()
        timer = setTimeout(finish, 0)
      } catch {
        finish(true)
      }
    }, PRINT_DELAY_MS)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('afterprint', finish)
      root.classList.remove('ep-printing')
    }
  }, [])

  const { counts, documents = [], overdue = [] } = data
  const number = (value) => (isCount(value) ? formatNumber(value) : '—')
  const { requirements, verified } = counts
  const ratio =
    isCount(requirements) && requirements > 0 && isCount(verified) && verified <= requirements
      ? ` (${formatPercent(Math.round((100 * verified) / requirements), lang)})`
      : ''
  const figures = [
    [t('ov50.report.documents'), number(counts.documents)],
    ...(engineering
      ? [
          [t('ov50.report.requirements'), number(requirements)],
          [t('ov50.report.verified'), number(verified) + ratio],
          [t('ov50.report.tests'), number(counts.tests)],
        ]
      : []),
    [t('ov50.report.completed'), number(counts.completed)],
    [t('ov50.report.inReview'), number(counts.inReview)],
    [t('ov50.report.draft'), number(counts.draft)],
  ]

  const waiting = new Set(overdue.map((row) => row.documentId))
  const active = documents.filter((doc) => ['draft', 'inReview'].includes(doc.status))
  const isLate = (doc) => Boolean(doc.dueAt) && (waiting.has(doc.id) || dueDay(doc.dueAt) < today)
  const late = active.filter(isLate).sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  const open = active.filter((doc) => !isLate(doc))
  const done = documents.filter((doc) => doc.status === 'completed')
  const lateText = (doc) => {
    const days = daysLate(doc.dueAt, today)
    return days > 0 ? counted(t, 'ov50.report.days', days) : t('ov50.report.today')
  }
  const statusText = (doc) => t(`ov50.report.${doc.status}`)
  const dueText = (doc) => doc.dueAt && formatDocumentDate(dueDay(doc.dueAt), { timeZone: 'UTC' })
  const identity = [
    [t('ov50.report.code'), (doc) => doc.code],
    [t('ov50.report.name'), (doc) => doc.title],
    [t('ov50.report.owner'), (doc) => doc.ownerName],
  ]
  const pending = [
    ...identity,
    [t('ov50.report.status'), statusText],
    [t('ov50.report.due'), dueText],
  ]
  const none = t('ov50.report.none')
  const banner = (
    <tr>
      <td>
        <div className="ep-print-banner" data-testid="print-banner">
          {t('ep.print.banner', {
            level: clearanceDisplay(data.marking, t).toLocaleUpperCase(
              lang === 'en' ? 'en-US' : 'tr-TR',
            ),
          })}
        </div>
      </td>
    </tr>
  )

  return createPortal(
    <div
      className="ep-print ep-print-report"
      data-testid="overview-report-print"
      aria-hidden="true"
    >
      <table className="ep-print-frame">
        <thead>{banner}</thead>
        <tfoot>{banner}</tfoot>
        <tbody>
          <tr>
            <td>
              <header className="ep-print-head">
                <h1>{data.project.name}</h1>
                <p className="ep-print-meta">{t('ov50.report.kind')}</p>
                <p className="ep-print-meta">
                  {t('ov50.report.prepared', { date: printedAt })} ·{' '}
                  {t('ov50.report.scope', { scope: t(`overview.controls.${data.scope}`) })}
                </p>
              </header>
              {data.availability?.truncated && <p>{t('ov50.report.truncated')}</p>}
              <table>
                <thead>
                  <tr>
                    {figures.map(([label]) => (
                      <th key={label} scope="col">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {figures.map(([label, value]) => (
                      <td key={label}>{value}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <DocumentTable
                title={t('ov50.report.late')}
                rows={late}
                columns={[...pending, [t('ov50.report.delay'), lateText]]}
                empty={none}
              />
              <DocumentTable
                title={t('ov50.report.open')}
                rows={open}
                columns={pending}
                empty={none}
              />
              <p className="ep-print-meta">{t('ov50.report.dueNote')}</p>
              <DocumentTable
                title={t('ov50.report.done')}
                rows={done}
                columns={[
                  ...identity,
                  [
                    t('ov50.report.updated'),
                    (doc) => doc.updatedAt && formatDocumentDate(doc.updatedAt),
                  ],
                ]}
                empty={none}
              />
              {counts.obsolete > 0 && (
                <p>{t('ov50.report.obsolete', { n: formatNumber(counts.obsolete) })}</p>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </div>,
    document.body,
  )
}
