// ============================================================================
//  TraceabilityMatrix.jsx  —  Tek bir matris tablosunu cizen bilesen.
//  Satir = kaynak (ust) kayitlar, sutun = hedefler. Dolu hucre = bag.
//   * Bos satir/sutun (bagsiz) KIRMIZI isaretlenir — bosluklar matrisin asil amacidir.
//   * Satir ve sutun basina bag sayisi (Σ), kapsama yuzdeleri, supheli bag (⚠) isareti.
//   * Hucre tiklama: yetki varsa bag kurar / (gerekceyle) kaldirir.
//   * Gorunen matrisi CSV olarak disa aktarir.
//   * Olcek: DOM'a yalniz pencere cizilir ("daha fazla" ile genisler).
// ============================================================================
import { useMemo, useRef, useState } from 'react'
import { useMatrixMotion } from '../matrix/useMatrixMotion.js'
import { IconCheck, IconAlert } from '../common/Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDisplayLabel } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import { matrixToCsv } from '../../utils/traceMatrix.js'
import { formatPercent } from '../../utils/percent.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

const ACCENT = {
  brand: { text: 'text-brand-600 dark:text-brand-400', cell: 'bg-brand-500' },
  violet: { text: 'text-violet-600 dark:text-violet-400', cell: 'bg-violet-500' },
}

export default function TraceabilityMatrix({
  title,
  description,
  model, // buildMatrix() sonucu
  accent = 'brand',
  onCellClick, // (row, col, cell|null) => void ; verilmezse hucreler salt-okunur
  canEdit = () => false, // (row, col) => boolean
  exportName = 'traceability-matrix',
  rowLabel = '',
  pageSize = 100,
}) {
  const { t } = useLang()
  const [rowLimit, setRowLimit] = useState(pageSize)
  const [colLimit, setColLimit] = useState(pageSize)
  const [onlyGaps, setOnlyGaps] = useState(false)
  const [query, setQuery] = useState('')
  const { rows: allRows, cols: allCols, rowCount, colCount, stats } = model
  const q = foldLoose(query).trim()
  const match = (r) => !q || foldLoose(`${r.text_id} ${getDisplayLabel(r).text}`).includes(q)
  const rows = useMemo(
    () => allRows.filter((r) => match(r) && (!onlyGaps || !(rowCount.get(r.id) > 0))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allRows, onlyGaps, rowCount, q],
  )
  const cols = useMemo(
    () => allCols.filter(match),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCols, q],
  )
  const shownRows = rows.length > rowLimit ? rows.slice(0, rowLimit) : rows
  const shownCols = cols.length > colLimit ? cols.slice(0, colLimit) : cols
  const a = ACCENT[accent] || ACCENT.brand
  const interactive = typeof onCellClick === 'function'
  const grid = useRef(null)
  useMatrixMotion(grid, rows, onlyGaps ? 'unlinked' : '')

  // In read-only mode keep a single tab stop. Arrow keys move inside the viewport.
  const moveInMatrix = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const delta = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[
      e.key
    ]
    const cell = e.target.closest('td')
    if (!delta || !cell) return
    e.preventDefault()
    const table = grid.current
    const i = cell.parentElement.sectionRowIndex + delta[0]
    const j = cell.cellIndex + delta[1]
    const next = table.tBodies[0].rows[i]?.cells[j]
    if (!next || j < 2) return
    next.focus({ preventScroll: true })
    const view = table.parentElement
    const box = next.getBoundingClientRect()
    const edge = view.getBoundingClientRect()
    const corner = table.tHead.rows[0].cells[0].getBoundingClientRect()
    if (box.left < corner.right) view.scrollLeft += box.left - corner.right
    else if (box.right > edge.right) view.scrollLeft += box.right - edge.right
    if (box.top < corner.bottom) view.scrollTop += box.top - corner.bottom
    else if (box.bottom > edge.bottom) view.scrollTop += box.bottom - edge.bottom
  }

  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const exportCsv = () => {
    const csv = matrixToCsv(model, { rows, cols, label: rowLabel })
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${exportName}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    fireDownloaded()
  }

  return (
    <div className="card overflow-hidden" data-testid="trace-matrix">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
        <div>
          <h3 className={`text-sm font-bold ${a.text}`}>{title}</h3>
          {description && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary btn-sm"
          data-testid="matrix-export"
          disabled={!rows.length || !cols.length}
          onClick={exportCsv}
        >
          <OutcomeIcon an="indir" signal={downloaded} size={15} /> {t('mtx.exportCsv')}
        </button>
      </div>

      {/* Kapsama ozeti */}
      <div
        className="grid grid-cols-2 gap-3 border-b border-slate-200 px-5 py-3 text-xs sm:grid-cols-5 dark:border-slate-800"
        data-testid="matrix-stats"
      >
        <Stat
          label={t('mtx.stat.rows')}
          value={`${stats.rowsCovered} / ${stats.rows}`}
          sub={formatPercent(stats.rowPct)}
          bad={stats.rows - stats.rowsCovered}
        />
        <Stat
          label={t('mtx.stat.cols')}
          value={`${stats.colsCovered} / ${stats.cols}`}
          sub={formatPercent(stats.colPct)}
          bad={stats.cols - stats.colsCovered}
        />
        <Stat label={t('mtx.stat.links')} value={stats.links} />
        <Stat label={t('mtx.stat.suspect')} value={stats.suspect} warn={stats.suspect > 0} />
        <div className="flex flex-col gap-1.5">
          <input
            className="input !py-1 text-xs"
            aria-label={t('mtx.search')}
            data-ot-arama=""
            placeholder={t('mtx.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={onlyGaps}
              onChange={(e) => setOnlyGaps(e.target.checked)}
            />
            {t('mtx.onlyGaps')}
          </label>
        </div>
      </div>

      {allRows.length === 0 || allCols.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-ui-text-3">{t('mtx.insufficient')}</div>
      ) : rows.length === 0 || cols.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-ui-text-3">{t('mtx.noMatch')}</div>
      ) : (
        <div className="max-h-[70vh] overflow-auto">
          <table
            ref={grid}
            className="border-collapse text-sm"
            onKeyDown={interactive ? undefined : moveInMatrix}
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 top-0 z-30 min-w-[300px] border-b border-r border-slate-200 bg-slate-50 px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400"
                >
                  {t('mtx.sourceTarget')}
                </th>
                <th
                  scope="col"
                  className="sticky top-0 z-20 border-b border-r border-slate-200 bg-slate-50 px-2 py-3 text-center text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800"
                  title={t('mtx.rowSum')}
                >
                  Σ
                </th>
                {shownCols.map((c) => {
                  const n = colCount.get(c.id) ?? 0
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      className={
                        'sticky top-0 z-20 border-b border-slate-200 px-1.5 py-2 align-bottom dark:border-slate-800 ' +
                        (n === 0
                          ? 'bg-rose-50 dark:bg-rose-950/40'
                          : 'bg-slate-50 dark:bg-slate-800')
                      }
                      title={`${c.text_id} — ${getDisplayLabel(c).text}${n === 0 ? ` (${t('mtx.empty')})` : ''}`}
                    >
                      <div className="mx-auto whitespace-nowrap font-mono text-xs font-bold text-slate-600 [writing-mode:vertical-rl] rotate-180 dark:text-slate-300">
                        {c.text_id}
                      </div>
                      <div
                        className={
                          'mt-1 text-center text-xs font-semibold ' +
                          (n === 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500')
                        }
                        data-testid="col-count"
                      >
                        {n}
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((r) => {
                const n = rowCount.get(r.id) ?? 0
                return (
                  <tr
                    key={r.id}
                    className={
                      n === 0
                        ? 'bg-rose-50/60 dark:bg-rose-950/20'
                        : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                    }
                    data-empty={n === 0 ? 'true' : undefined}
                  >
                    <th
                      scope="row"
                      className={
                        'sticky left-0 z-10 border-b border-r border-slate-200 px-4 py-2 text-left dark:border-slate-800 ' +
                        (n === 0 ? 'bg-rose-50 dark:bg-rose-950/40' : 'bg-white dark:bg-slate-900')
                      }
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 whitespace-nowrap font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                          {r.text_id}
                        </span>
                        <span className="max-w-[220px] truncate text-xs font-normal text-slate-700 dark:text-slate-200">
                          {getDisplayLabel(r).text}
                        </span>
                      </div>
                    </th>
                    <td
                      className={
                        'border-b border-r border-slate-200 px-2 py-2 text-center text-xs font-semibold dark:border-slate-800 ' +
                        (n === 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-600 dark:text-slate-300')
                      }
                      data-testid="row-count"
                      data-mx-missing={onlyGaps && rowCount.get(r.id) === 0 ? '' : undefined}
                    >
                      {n === 0 ? t('mtx.empty') : n}
                    </td>
                    {shownCols.map((c) => {
                      const cell = model.cell(r, c)
                      const editable = interactive && canEdit(r, c)
                      const label = `${r.text_id} ↔ ${c.text_id}`
                      const mark = cell ? (
                        <span
                          className={`mx-auto flex h-6 w-6 items-center justify-center rounded-md text-white ${
                            cell.suspect ? 'bg-amber-500' : a.cell
                          }`}
                        >
                          {cell.suspect ? (
                            <IconAlert size={14} aria-hidden="true" />
                          ) : (
                            <IconCheck size={15} aria-hidden="true" />
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                      )
                      return (
                        <td
                          key={c.id}
                          tabIndex={
                            interactive
                              ? undefined
                              : r === shownRows[0] && c === shownCols[0]
                                ? 0
                                : -1
                          }
                          aria-label={interactive ? undefined : label}
                          className="border-b border-slate-100 px-1 py-1 text-center focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-accent dark:border-slate-800/60"
                        >
                          {editable ? (
                            <button
                              type="button"
                              className="mx-auto flex h-7 w-7 items-center justify-center rounded-md hover:ring-2 hover:ring-brand-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                              title={
                                cell
                                  ? `${label} — ${t('mtx.clickRemove')}${cell.suspect ? ` (${t('mtx.suspect')})` : ''}`
                                  : `${label} — ${t('mtx.clickAdd')}`
                              }
                              aria-label={`${label}: ${cell ? t('mtx.clickRemove') : t('mtx.clickAdd')}`}
                              onClick={() => onCellClick(r, c, cell)}
                            >
                              {mark}
                            </button>
                          ) : (
                            <span
                              title={
                                cell
                                  ? `${label}${cell.suspect ? ` (${t('mtx.suspect')})` : ''}`
                                  : undefined
                              }
                            >
                              {mark}
                              {cell && <span className="sr-only">{label}</span>}
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {(shownRows.length < rows.length || shownCols.length < cols.length) && (
        <div
          data-testid="matrix-window"
          className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
        >
          <span>
            {t('mtx.window', {
              rows: shownRows.length,
              totalRows: rows.length,
              cols: shownCols.length,
              totalCols: cols.length,
            })}
          </span>
          {shownRows.length < rows.length && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              data-testid="matrix-more-rows"
              onClick={() => setRowLimit((n) => n + pageSize)}
            >
              {t('mtx.moreRows')}
            </button>
          )}
          {shownCols.length < cols.length && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              data-testid="matrix-more-cols"
              onClick={() => setColLimit((n) => n + pageSize)}
            >
              {t('mtx.moreCols')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, sub, bad = 0, warn = false }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase text-ui-text-3">{label}</div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={
            'text-base font-extrabold ' +
            (warn ? 'text-amber-600' : 'text-slate-800 dark:text-slate-100')
          }
        >
          {value}
        </span>
        {sub && <span className="text-slate-500">{sub}</span>}
        {bad > 0 && <span className="text-rose-600 dark:text-rose-400">({bad})</span>}
      </div>
    </div>
  )
}
