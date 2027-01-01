// İki panelde de çoklu seçim, sürükleme iki panelden de başlayabilir. Sürüklerken satır yüksekliği
// değişmez: hedef rozeti ve neden satırın üstüne biner. Satırın her yeri bırakma hedefidir.
import { memo, useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle } from 'react'
import { sure } from '../../utils/motionTempo.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { useWindowedRows } from '../../hooks/useWindowedRows.js'
import { EmptyState, Input, Select, SkeletonRows } from '../ui/index.js'
import { IconAlert, IconLink } from '../common/Icons.jsx'
import { linkTypeLabel } from '../../utils/valueLabels.js'
import { edgeScrollStep, ROW_GAP_FILTERS, sourceValue } from '../../utils/linkWorkbench.js'
import { DROP_GLOW_STYLE } from '../trace-visuals/traceVisualUtils.js'
import '../../styles/motion-trace.css'
import '../../styles/motion-changes.css'

const WINDOW_AFTER = 150
const FLASH_MS = 700
// Kenarda bu kadar tutulmadan liste kaymaya başlamaz.
const EDGE_HOLD_MS = 350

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
  dragging,
  flash,
  drop,
  over,
  draggable,
  onClick,
  onKeyDown,
  onCheck,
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
  const tone =
    over && dragOn
      ? faded
        ? 'bg-ui-surface-3'
        : 'bg-ui-ok-bg'
      : selected
        ? 'bg-ui-accent-soft'
        : counterpart
          ? 'bg-ui-warn-bg/50'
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
      aria-keyshortcuts="Space Enter Control+A Shift+F10"
      onClick={(e) => {
        if (e.currentTarget.contains(e.target) && !e.target.closest('button,[role="menu"]'))
          onClick(e)
      }}
      onMouseDown={(e) => {
        // Shift ile aralık seçerken tarayıcı metni işaretlemesin.
        if (e.shiftKey) e.preventDefault()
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
      className={`${ROW_BASE} ${tone} ${ring} ${(faded && !over) || dragging ? 'opacity-50' : ''} ${dragOn ? 'tm-target-fade' : ''} ${flash ? 'tc-flash relative' : ''} ${draggable ? 'cursor-grab' : 'cursor-pointer'}`}
    >
      <td className="py-1.5 pl-3 align-top">
        <label className="ui-check-hit" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onCheck}
            onClick={(e) => e.stopPropagation()}
            tabIndex={-1}
            aria-label={t('lw.row.select', { code: row.code })}
            className="h-4 w-4 accent-[rgb(var(--ui-accent))]"
            data-testid={`lw-check-${row.id}`}
          />
        </label>
      </td>
      <td className="relative px-2 py-1.5 align-top">
        <div className="flex min-h-6 flex-wrap items-center gap-x-2">
          <span className="whitespace-nowrap font-mono text-xs text-ui-accent-soft-fg">
            {row.code}
          </span>
          <span className="text-xs text-ui-text-2">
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
            className={
              over
                ? 'pointer-events-none absolute inset-x-1 bottom-0.5 z-10 truncate rounded border border-ui-line bg-ui-surface px-1.5 py-0.5 text-xs text-ui-text'
                : 'sr-only'
            }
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
                    className="ui-focus inline-flex min-w-0 items-center gap-1 rounded bg-ui-surface px-1.5 py-0.5 text-[11px] font-semibold text-ui-text hover:bg-ui-warn-bg"
                  >
                    {commands?.sentence ? (
                      <span
                        data-preserve-case=""
                        className="whitespace-normal text-left [overflow-wrap:anywhere]"
                      >
                        {commands.sentence}
                      </span>
                    ) : (
                      <>
                        <span aria-hidden="true">{c.outgoing ? '→' : '←'}</span>
                        {typeName(c.type, c.outgoing)}
                      </>
                    )}
                  </button>
                  {commands && (
                    <ContextActions
                      {...commands}
                      label={
                        commands.sentence || commands.label + ' · ' + typeName(c.type, c.outgoing)
                      }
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
        className="relative py-1.5 pr-[7px] align-top text-xs tabular-nums text-ui-text-2"
        title={t('lw.row.links.hint', { n: row.linkCount })}
      >
        <div className="flex h-6 items-center justify-end gap-1">
          <IconLink size={14} />
          <span data-testid={`lw-count-${row.id}`}>{row.linkCount}</span>
          <span className="sr-only"> {t('lw.row.links.sr')}</span>
          {actions && (
            <ContextActions
              label={row.code || row.title}
              items={actions}
              testId={`lw-actions-${row.id}`}
            />
          )}
        </div>
        {dragOn && (drop?.state === 'ok' || drop?.state === 'partial') && (
          <div
            className={`pointer-events-none absolute right-full top-1.5 z-10 whitespace-nowrap rounded bg-ui-surface px-1 text-xs font-semibold ${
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
  onEnter, // (side, row) → true: Enter bağlama penceresini açtı
  dragOn = false,
  draggingIds, // Set<id>: bu panelden sürüklenen maddeler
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
  const anchor = useRef(null) // Shift ile aralık seçiminin başladığı satır
  const [overId, setOverId] = useState(null)
  const [flashId, setFlashId] = useState(null) // "Karşı Satırı Göster" ile gelinen satır
  useEffect(() => {
    if (!dragOn) setOverId(null)
  }, [dragOn])
  useEffect(() => {
    if (!flashId) return undefined
    const timer = setTimeout(() => setFlashId(null), sure(FLASH_MS))
    return () => clearTimeout(timer)
  }, [flashId])
  // Sürüklerken listenin üst ya da alt kenarında tutulan madde listeyi kaydırır.
  useEffect(() => {
    if (!dragOn) return undefined
    let y = null
    let frame = 0
    let since = 0 // kenara girilen an: en alttaki satıra bırakmak isteyenin altından liste hemen kaçmaz
    const step = (now) => {
      frame = 0
      const el = wrapRef.current
      const box = el?.getBoundingClientRect()
      const by = box && y !== null ? edgeScrollStep(y, box.top, box.bottom) : 0
      if (!by) {
        since = 0
        return
      }
      since ||= now
      if (now - since > EDGE_HOLD_MS) el.scrollTop += by
      frame = requestAnimationFrame(step)
    }
    const onOver = (e) => {
      const box = wrapRef.current?.getBoundingClientRect()
      const inside = box && e.clientX >= box.left && e.clientX <= box.right
      y = inside && e.clientY >= box.top && e.clientY <= box.bottom ? e.clientY : null
      if (y !== null && !frame) frame = requestAnimationFrame(step)
    }
    const onLeave = (e) => {
      if (!e.relatedTarget) y = null
    }
    window.addEventListener('dragover', onOver, true)
    window.addEventListener('dragleave', onLeave, true)
    return () => {
      window.removeEventListener('dragover', onOver, true)
      window.removeEventListener('dragleave', onLeave, true)
      cancelAnimationFrame(frame)
    }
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
    // Satır listede yoksa (süzgeçte gizli ya da başka dokümanda) false döner.
    focusRow(id) {
      const index = indexOf.get(id)
      if (index == null) return false
      focusRow(index)
      setFlashId(id)
      return true
    },
  }))
  const onRowKey = (e, row) => {
    const i = indexOf.get(row.id)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
      focusRow(next)
      if (e.shiftKey && rows[next]) onToggle(rows[next].id, true)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      focusRow(e.key === 'Home' ? 0 : rows.length - 1)
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (e.key === 'Enter' && onEnter?.(side, row)) return
      pick(row, { toggle: true })
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault()
      onSelectAll(rows.map((r) => r.id))
    } else if (e.key === 'Escape') {
      onClear()
    }
  }
  const pick = (row, { shift = false, toggle = false }) => {
    setCursor(row.id)
    const start = shift ? indexOf.get(anchor.current) : undefined
    if (start !== undefined) {
      const end = indexOf.get(row.id)
      for (const r of rows.slice(Math.min(start, end), Math.max(start, end) + 1))
        onToggle(r.id, true)
      return
    }
    anchor.current = row.id
    if (toggle) onToggle(row.id)
    else onSelectOnly(row.id)
  }
  const onRowClick = (e, row) =>
    pick(row, { shift: e.shiftKey, toggle: e.shiftKey || e.ctrlKey || e.metaKey })

  // İstek ATILMAZ: durum sürükleme başında tek toplu istekle alınmıştır. Uygun olmayan satır da
  // bırakmayı kabul eder, nedeni üst bileşen söyler. Liste kayarken bırakınca tarayıcı `dragover`
  // değil `dragenter` yanıtına bakar, ikisi de kabul edilir.
  const acceptDrag = (e, row) => {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'link'
    if (overId !== row.id) setOverId(row.id)
  }

  const hidden = [...selected].filter((rowId) => !indexOf.has(rowId)).length
  const selectedText = t(hidden ? 'lw.pane.selectedHidden' : 'lw.pane.selected', {
    n: selected.size,
    k: hidden,
  })
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface"
      aria-label={title}
      data-testid={id}
      data-side={side}
    >
      <header className="space-y-2 border-b border-ui-line px-4 py-3">
        <div className="flex h-5 items-center gap-2 whitespace-nowrap">
          <h2 className="shrink-0 text-sm font-bold text-ui-text">{title}</h2>
          {srcValue && (
            <span className="shrink-0 text-[13px] text-ui-text-2" data-testid={`${id}-count`}>
              {t('lw.pane.count', { n: rows.length, total: totalInSource })}
            </span>
          )}
          <span
            className={`ml-auto min-w-0 truncate text-[13px] ${selected.size ? 'font-semibold text-ui-accent-soft-fg' : 'sr-only'}`}
            role="status"
            title={selectedText}
            data-testid={`${id}-selected`}
          >
            {selectedText}
          </span>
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
            data-ot-arama=""
            placeholder={t('lw.pane.search')}
            aria-label={t('lw.pane.search')}
            className="min-w-[140px] flex-1"
            data-testid={`${id}-search`}
          />
          <Select
            value={gapFilter}
            onChange={(e) => onGapFilter(e.target.value)}
            aria-label={t('ec.lw.gapFilter', { pane: title })}
            className="!w-auto"
            data-testid={`${id}-gap`}
          >
            <option value="">{t('ec.lw.gapAll')}</option>
            {ROW_GAP_FILTERS.map((g) => (
              <option key={g} value={g}>
                {t(g === 'none' ? 'lw.pane.unlinked' : `ec.lw.gap.${g}`)}
              </option>
            ))}
          </Select>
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
          <SkeletonRows label={t('app.loading')} />
        ) : docState?.error ? (
          <div role="alert" className="min-h-full content-center">
            <EmptyState icon={<IconAlert size={32} />} title={docState.error} />
          </div>
        ) : rows.length === 0 ? (
          <div className="grid min-h-full place-items-center" data-testid={`${id}-empty`}>
            <EmptyState
              icon={<IconLink size={32} />}
              title={
                !srcValue
                  ? emptyPrompt || t(documents.length ? 'lw.src.start' : 'lw.src.none')
                  : t(totalInSource === 0 ? 'lw.pane.empty' : 'lw.pane.emptyFilter')
              }
            />
          </div>
        ) : (
          <table
            className="w-full table-fixed border-collapse"
            role="grid"
            aria-label={title}
            aria-multiselectable="true"
          >
            <colgroup>
              <col className="w-9" />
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
                    dragging={Boolean(draggingIds?.has(row.id))}
                    flash={flashId === row.id}
                    drop={drop}
                    over={overId === row.id}
                    draggable={Boolean(onDragStart)}
                    onClick={(e) => onRowClick(e, row)}
                    onKeyDown={(e) => onRowKey(e, row)}
                    onCheck={(e) =>
                      pick(row, { shift: Boolean(e.nativeEvent.shiftKey), toggle: true })
                    }
                    onOpenLink={onOpenLink}
                    onDragStart={(e) => onDragStart?.(e, row, side)}
                    onDragEnd={onDragEnd}
                    onDragEnter={(e) => acceptDrag(e, row)}
                    onDragOver={(e) => acceptDrag(e, row)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setOverId(null)
                      onDropRow?.(e, row, side)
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
