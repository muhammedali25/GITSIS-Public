// Solda çoklu, sağda tekli seçim. Sürükleme iki panelden de başlayabilir.
import { memo, useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle } from 'react'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { useWindowedRows } from '../../hooks/useWindowedRows.js'
import { Input, Select } from '../ui/index.js'
import { linkTypeLabel } from '../../utils/valueLabels.js'
import { ROW_GAP_FILTERS, sourceValue } from '../../utils/linkWorkbench.js'
import { DROP_GLOW_STYLE } from '../trace-visuals/traceVisualUtils.js'
import '../../styles/motion-trace.css'

const WINDOW_AFTER = 150

function SourceSelect({ id, value, onChange, documents, label }) {
  const { t } = useLang()
  return (
    <Select
      id={id}
      value={value}
      disabled={!documents.length}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="min-w-0 w-full max-w-full"
      data-testid={`${id}-source`}
    >
      <option value="">{t('lw.src.pick')}</option>
      {documents.map((d) => (
        <option key={d.id} value={sourceValue('doc', d.id)}>
          {d.code} — {d.title}
        </option>
      ))}
    </Select>
  )
}

const ROW_BASE =
  'group border-b border-ui-line text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ui-accent'

const Row = memo(function Row({
  row,
  selected,
  tabbable,
  counterpart,
  actions,
  linkActions,
  dragOn,
  drop,
  over,
  draggable,
  onClick,
  onKeyDown,
  onToggle,
  onOpenLink,
  onDragStart,
  onDragEnd,
  onDragEnter,
  onDragOver,
  onDrop,
  typeName,
}) {
  const { t } = useLang()
  const [expanded, setExpanded] = useState(false)
  const faded = dragOn && drop?.state === 'none'
  const tone = selected
    ? 'bg-ui-accent-soft'
    : counterpart
      ? 'bg-ui-warn-bg/50'
      : over && dragOn && !faded
        ? 'bg-ui-ok-bg'
        : 'bg-ui-surface hover:bg-ui-surface-2'
  const ring = dragOn
    ? drop?.state === 'ok'
      ? 'tm-target-glow shadow-[inset_3px_0_0_rgb(var(--ui-ok))]'
      : drop?.state === 'partial'
        ? 'shadow-[inset_3px_0_0_rgb(var(--ui-warn))]'
        : ''
    : ''
  return (
    <tr
      data-row-id={row.id}
      data-testid={`lw-row-${row.id}`}
      data-drop-state={dragOn ? drop?.state || 'unknown' : undefined}
      role="row"
      aria-selected={selected}
      tabIndex={tabbable ? 0 : -1}
      draggable={draggable}
      {...actionTarget}
      aria-keyshortcuts="Shift+F10"
      onClick={(e) => {
        if (e.currentTarget.contains(e.target) && !e.target.closest('button,[role="menu"]'))
          onClick(e)
      }}
      onKeyDown={(e) => {
        actionTarget.onKeyDown(e)
        if (!e.defaultPrevented && e.target === e.currentTarget) onKeyDown(e)
      }}
      onDragStart={draggable ? onDragStart : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      onDragEnter={dragOn ? onDragEnter : undefined}
      onDragOver={dragOn ? onDragOver : undefined}
      onDrop={dragOn ? onDrop : undefined}
      style={dragOn && over && drop?.state === 'ok' ? DROP_GLOW_STYLE : undefined}
      aria-describedby={faded ? `lw-why-${row.id}` : undefined}
      title={faded ? drop?.text : undefined}
      className={`${ROW_BASE} ${tone} ${ring} ${faded ? 'opacity-50' : ''} ${dragOn ? 'tm-target-fade' : ''} ${draggable ? 'cursor-grab' : 'cursor-pointer'}`}
    >
      <td className="w-8 px-2 py-1.5 align-top">
        <label className="ui-check-hit" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggle(row.id)}
            onClick={(e) => e.stopPropagation()}
            tabIndex={-1}
            aria-label={t('lw.row.select', { code: row.code })}
            className="h-3.5 w-3.5 accent-[rgb(var(--ui-accent))]"
            data-testid={`lw-check-${row.id}`}
          />
        </label>
      </td>
      <td className="px-1 py-1.5 align-top">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="whitespace-nowrap font-mono text-xs font-bold text-ui-accent-soft-fg">
            {row.code}
          </span>
          <span className="text-xs text-ui-text-3">
            {t(row.kind === 'test' ? 'lw.row.kindTest' : 'lw.row.kindReq')}
          </span>
          {row.locked && (
            <span
              className="text-xs font-semibold text-ui-ok"
              title={t('lw.row.locked.hint')}
              data-testid={`lw-locked-${row.id}`}
            >
              <span aria-hidden="true">🔒</span> {t('lw.row.locked')}
            </span>
          )}
        </div>
        <div
          className="whitespace-normal break-words text-ui-text"
          data-testid={`lw-title-${row.id}`}
        >
          {row.title}
        </div>
        {row.body && row.body !== row.title && (
          <div
            className="mt-0.5 whitespace-pre-line break-words text-xs text-ui-text-2"
            data-testid={`lw-body-${row.id}`}
          >
            {row.body}
          </div>
        )}
        {faded && (
          <div
            id={`lw-why-${row.id}`}
            className="mt-0.5 text-xs italic text-ui-text-2"
            data-testid={`lw-why-${row.id}`}
          >
            <span aria-hidden="true">⊘ </span>
            {drop?.text}
          </div>
        )}
        {counterpart && (
          <div className="mt-1 flex flex-wrap gap-1" data-testid={`lw-links-${row.id}`}>
            {counterpart.slice(0, expanded ? undefined : 3).map((c) => {
              const commands = linkActions?.(c)
              if (linkActions && !commands) return null
              return (
                <span
                  key={c.linkId}
                  {...actionTarget}
                  className="inline-flex max-w-full items-center gap-1 rounded border border-ui-warn/50 px-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    data-lw-link={c.linkId}
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenLink(c)
                    }}
                    title={t('lw.link.open')}
                    data-testid={`lw-link-chip-${c.linkId}`}
                    className="ui-focus inline-flex items-center gap-1 rounded bg-ui-surface px-1.5 py-0.5 text-[11px] font-semibold text-ui-text hover:bg-ui-warn-bg"
                  >
                    <span aria-hidden="true">{c.outgoing ? '→' : '←'}</span>
                    {typeName(c.type, c.outgoing)}
                  </button>
                  {commands && (
                    <ContextActions
                      {...commands}
                      label={commands.label + ' · ' + typeName(c.type, c.outgoing)}
                      testId={`lw-link-actions-${c.linkId}`}
                    />
                  )}
                </span>
              )
            })}
            {counterpart.length > 3 && (
              <button
                type="button"
                className="ui-focus rounded px-2 text-xs text-ui-text-3"
                aria-expanded={expanded}
                onClick={(e) => {
                  e.stopPropagation()
                  setExpanded(!expanded)
                }}
              >
                {expanded ? '−' : '+'}
                {counterpart.length - 3}
              </button>
            )}
          </div>
        )}
      </td>
      <td
        className="w-[4.5rem] px-2 py-1.5 text-right align-top text-xs tabular-nums text-ui-text-2"
        title={t('lw.row.links.hint', { n: row.linkCount })}
      >
        <span aria-hidden="true">⛓ </span>
        <span data-testid={`lw-count-${row.id}`}>{row.linkCount}</span>
        <span className="sr-only"> {t('lw.row.links.sr')}</span>
        {actions && (
          <ContextActions
            label={row.code || row.title}
            items={actions}
            testId={`lw-actions-${row.id}`}
          />
        )}
        {dragOn && (drop?.state === 'ok' || drop?.state === 'partial') && (
          <div
            className={`mt-0.5 whitespace-nowrap text-xs font-semibold ${
              drop.state === 'ok' ? 'text-ui-ok' : 'text-ui-warn'
            }`}
            data-testid={`lw-drop-${row.id}`}
          >
            <span aria-hidden="true">{drop.state === 'ok' ? '✓ ' : '◐ '}</span>
            {drop.state === 'ok'
              ? t('lw.drop.ok')
              : t('lw.drop.partial', { n: drop.ok, total: drop.total })}
          </div>
        )}
      </td>
    </tr>
  )
})

export default function LinkPane({
  id, // 'lw-left' | 'lw-right' (test kimliği öneki)
  side, // 'source' | 'target'
  title,
  rows, // süzgeçten geçmiş satırlar
  totalInSource, // süzgeç öncesi sayı
  sourceValue: srcValue,
  emptyPrompt,
  onSourceChange,
  documents,
  docState, // { loading, error }
  query,
  onQuery,
  gapFilter = '', // '' | none | noParent | noTest (ROW_GAP_FILTERS)
  onGapFilter,
  selected, // Set<id>
  onToggle,
  onSelectOnly,
  onSelectAll,
  onClear,
  counterparts, // Map(otherId → [{ linkId, type, outgoing }])
  focusApi,
  rowActions,
  linkActions,
  onOpenLink,
  dragOn = false,
  dropInfo, // (row) => { state, text } | null
  onDragStart, // (e, row) → sürüklenecek kimlikler üst bileşende belirlenir
  onDragEnd,
  onDropRow, // (e, row)
}) {
  const { t } = useLang()
  const { model } = useDataModel()
  const lang = t('lang.code') === 'en' ? 'en' : 'tr'
  const wrapRef = useRef(null)
  const bodyRef = useRef(null)
  const [cursor, setCursor] = useState(null) // roving odak satırı
  const [overId, setOverId] = useState(null)
  useEffect(() => {
    if (!dragOn) setOverId(null)
  }, [dragOn])
  const windowing = rows.length > WINDOW_AFTER
  const win = useWindowedRows({
    enabled: windowing,
    rows,
    estimate: 62,
    wrapperRef: wrapRef,
    bodyRef,
    scrollY: true,
  })
  const visible = win.windowed ? rows.slice(win.start, win.end) : rows
  // Çip: odaktaki öğe bağın üst ucuysa ileri adı ("karşılanır"), alt ucuysa geri adı ("karşılar") — veri modelinden.
  const typeName = useCallback(
    (k, outgoing = true) =>
      model.linkName(k, outgoing ? 'forward' : 'backward', lang) || linkTypeLabel(k, t),
    [model, lang, t],
  )
  const cursorId = cursor && rows.some((r) => r.id === cursor) ? cursor : rows[0]?.id
  const indexOf = useMemo(() => new Map(rows.map((r, i) => [r.id, i])), [rows])

  const focusRow = (idx) => {
    const r = rows[idx]
    if (!r) return
    setCursor(r.id)
    win.revealIndex?.(idx)
    requestAnimationFrame(() =>
      [...(wrapRef.current?.querySelectorAll('tr[data-row-id]') || [])]
        .find((el) => el.getAttribute('data-row-id') === r.id)
        ?.focus(),
    )
  }
  useImperativeHandle(focusApi, () => ({
    focusRow(id) {
      const index = indexOf.get(id)
      if (index != null) focusRow(index)
    },
  }))
  const onRowKey = (e, row) => {
    const i = indexOf.get(row.id)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
      focusRow(next)
      if (e.shiftKey && side === 'source' && rows[next]) onToggle(rows[next].id, true)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      focusRow(e.key === 'Home' ? 0 : rows.length - 1)
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (side === 'source') onToggle(row.id)
      else onSelectOnly(row.id, true)
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && side === 'source') {
      e.preventDefault()
      onSelectAll(rows.map((r) => r.id))
    } else if (e.key === 'Escape') {
      onClear()
    }
  }
  const onRowClick = (e, row) => {
    setCursor(row.id)
    if (side === 'source') {
      if (e.ctrlKey || e.metaKey || e.shiftKey) onToggle(row.id)
      else onSelectOnly(row.id)
    } else onSelectOnly(row.id, true)
  }

  const sourceCount = side === 'source' ? selected.size : 0
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded-lg border border-ui-line bg-ui-surface"
      aria-label={title}
      data-testid={id}
      data-side={side}
    >
      <header className="space-y-2 border-b border-ui-line px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold text-ui-text">{title}</h2>
          <span className="text-xs text-ui-text-3" data-testid={`${id}-count`}>
            {t('lw.pane.count', { n: rows.length, total: totalInSource })}
          </span>
          {side === 'source' && (
            <span className="ml-auto text-xs font-semibold text-ui-accent-soft-fg" role="status">
              {t('lw.pane.selected', { n: sourceCount })}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SourceSelect
            id={id}
            value={srcValue}
            onChange={onSourceChange}
            documents={documents}
            label={title}
          />
          <Input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={t('lw.pane.search')}
            aria-label={t('lw.pane.search')}
            className="min-w-[140px] flex-1"
            data-testid={`${id}-search`}
          />
          <select
            value={gapFilter}
            onChange={(e) => onGapFilter(e.target.value)}
            aria-label={t('ec.lw.gapFilter', { pane: title })}
            className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-xs text-ui-text"
            data-testid={`${id}-gap`}
          >
            <option value="">{t('ec.lw.gapAll')}</option>
            {ROW_GAP_FILTERS.map((g) => (
              <option key={g} value={g}>
                {t(g === 'none' ? 'lw.pane.unlinked' : `ec.lw.gap.${g}`)}
              </option>
            ))}
          </select>
          {side === 'source' && selected.size > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg underline"
              data-testid={`${id}-clear`}
            >
              {t('lw.pane.clear')}
            </button>
          )}
        </div>
      </header>
      <div
        ref={wrapRef}
        data-lw-scroll=""
        className="min-h-0 flex-1 overflow-y-auto"
        data-testid={`${id}-scroll`}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOverId(null)
        }}
      >
        {docState?.loading ? (
          <p className="p-4 text-[13px] text-ui-text-3" role="status">
            {t('app.loading')}
          </p>
        ) : docState?.error ? (
          <p className="p-4 text-[13px] text-ui-err" role="alert">
            {docState.error}
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-[13px] text-ui-text-3" data-testid={`${id}-empty`}>
            {!srcValue
              ? emptyPrompt || t(documents.length ? 'lw.src.start' : 'lw.src.none')
              : t(totalInSource === 0 ? 'lw.pane.empty' : 'lw.pane.emptyFilter')}
          </p>
        ) : (
          <table className="w-full table-fixed border-collapse" role="grid" aria-label={title}>
            <colgroup>
              <col className="w-8" />
              <col />
              <col className="w-[4.5rem]" />
            </colgroup>
            <tbody ref={bodyRef}>
              {win.windowed && (
                <tr aria-hidden="true" data-win-spacer="top" style={{ height: win.topPad }}>
                  <td colSpan={3} className="!border-0 !p-0" />
                </tr>
              )}
              {visible.map((row) => {
                const drop = dragOn ? dropInfo?.(row) : null
                return (
                  <Row
                    key={row.id}
                    row={row}
                    selected={selected.has(row.id)}
                    tabbable={row.id === cursorId}
                    counterpart={counterparts?.get(row.id) || null}
                    actions={rowActions?.(side, row, counterparts?.get(row.id))}
                    linkActions={linkActions ? (c) => linkActions(side, c) : null}
                    dragOn={dragOn}
                    drop={drop}
                    over={overId === row.id}
                    draggable={Boolean(onDragStart)}
                    onClick={(e) => onRowClick(e, row)}
                    onKeyDown={(e) => onRowKey(e, row)}
                    onToggle={(rid, add) => onToggle(rid, add)}
                    onOpenLink={onOpenLink}
                    onDragStart={(e) => onDragStart?.(e, row, side)}
                    onDragEnd={onDragEnd}
                    onDragEnter={() => setOverId(row.id)}
                    onDragOver={(e) => {
                      // İstek ATILMAZ: durum sürükleme başında tek toplu istekle alınmıştır.
                      if (dropInfo && drop?.state === 'none') return
                      e.preventDefault()
                      if (e.dataTransfer) e.dataTransfer.dropEffect = 'link'
                      if (overId !== row.id) setOverId(row.id)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      setOverId(null)
                      if (drop?.state !== 'none') onDropRow?.(e, row, side)
                    }}
                    typeName={typeName}
                  />
                )
              })}
              {win.windowed && (
                <tr aria-hidden="true" data-win-spacer="bottom" style={{ height: win.bottomPad }}>
                  <td colSpan={3} className="!border-0 !p-0" />
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
