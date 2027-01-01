// ============================================================================
//  ProductTreeList.jsx — Ürün ağacının liste görünümü: girintili satırlar, sürükle-bırak ile
//  taşıma (önce / sonra / içine), belge bırakma ve klavye (ok tuşları, Alt+ok, F2, Enter).
//  Taşıma hesabı listMoves.js'te (saf, testli). >300 satırda pencereli çizilir.
// ============================================================================
import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { animate } from 'motion/mini'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState } from '../../components/ui/index.js'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import { partActions } from './partActions.js'
import { IconChevron } from '../../components/common/Icons.jsx'
import { useReducedMotion } from '../../hooks/useMotionValue.js'
import { useWindowedRows } from '../../hooks/useWindowedRows.js'
import { WINDOW_THRESHOLD } from '../../utils/windowing.js'
import { ENTER_MS, FILTER_MS, motionAllowed } from './treeMotion.js'
import { errorText } from '../../utils/errors.js'
import {
  DOCUMENT_MIME,
  hasDocumentDrag,
  keyboardMove,
  quiet,
  resolveMove,
  zoneOf,
} from './listMoves.js'
import '../../styles/motion-product-tree-panel.css'
import './branchMotion.css'

const ITEM_MIME = 'application/x-gitsis-product-item'
const COLUMNS = '8rem minmax(12rem,1fr) 6.5rem minmax(0,14rem) 5rem 2rem'
const INDENT_PX = 16
const MAX_VISIBLE_CHIPS = 2

// Brief, inert labels keep the departing slots legible while the live rows
// immediately expose the filtered navigation order to keyboard and AT users.
function LeavingParts({ slots, levelName, onDone }) {
  const layer = useRef(null)
  useLayoutEffect(() => {
    const fade = animate(
      Array.from(layer.current.children),
      { opacity: [1, 0], transform: ['translateY(0) scale(1)', 'translateY(-6px) scale(.88)'] },
      { duration: motionDuration(0.24), ease: [0.4, 0, 0.3, 1] },
    )
    let active = true
    fade.finished.then(() => {
      if (active) onDone(null)
    })
    return () => {
      active = false
      fade.cancel()
    }
  }, [slots, onDone])
  return (
    <div ref={layer} aria-hidden="true" className="pointer-events-none select-none">
      {slots.map(({ row, top }) => (
        <div
          key={row.key}
          className="ptp-cells absolute inset-x-0 grid min-h-[36px] origin-left items-center gap-x-3 border-b border-ui-line text-[13px] text-ui-text-2"
          style={{ top, gridTemplateColumns: COLUMNS }}
        >
          <span className="truncate font-mono text-xs">{row.item.partNo || '—'}</span>
          <span
            className="truncate font-medium"
            style={{ paddingLeft: (row.depth - 1) * INDENT_PX + 28 }}
          >
            {row.item.name}
          </span>
          <span>
            <Badge>{levelName(row.depth)}</Badge>
          </span>
        </div>
      ))}
    </div>
  )
}

function flatten(tree, expandedIds) {
  const out = []
  const walk = (parentId, depth) => {
    if (depth > 30) return
    const kids = tree.childrenOf(parentId) || []
    kids.forEach((item, index) => {
      const sub = tree.childrenOf(item.id) || []
      out.push({
        id: item.id,
        key: tree.keyOf?.(item.id) ?? item.id,
        item,
        depth,
        parentId,
        index,
        posInSet: index + 1,
        setSize: kids.length,
        hasKids: sub.length > 0,
      })
      if (sub.length > 0 && expandedIds?.has(item.id)) walk(item.id, depth + 1)
    })
  }
  walk(null, 1)
  return out
}

export default function ProductTreeList({
  tree,
  partTree = tree,
  selectedId,
  onSelect,
  expandedIds,
  partCommands,
  onToggle,
  searchMatches = null,
  docHref = null,
  onOpenDoc,
  focusTarget = null,
}) {
  const { t } = useLang()
  const canEdit = Boolean(tree.canEdit)
  const canMove = canEdit && tree.canArrange !== false
  const rows = useMemo(
    () => flatten(partTree, expandedIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partTree, partTree.items, expandedIds],
  )
  const [focusId, setFocusId] = useState(null)
  const [hint, setHint] = useState(null) // { id, zone, valid }
  const [docHover, setDocHover] = useState(null)
  const [draggingId, setDraggingId] = useState(null)
  const [newLink, setNewLink] = useState(null)
  const [renaming, setRenaming] = useState(null) // { id, draft, error, busy }
  const [announce, setAnnounce] = useState('')
  const dragId = useRef(null)
  const pendingFocus = useRef(null)
  const revealRef = useRef(null)
  const focusReq = useRef(null)
  const lastSel = useRef(selectedId)
  const skipBlur = useRef(false)
  const rowEls = useRef(new Map())
  const prevTops = useRef(null)
  const narrowed = partTree !== tree
  const [leaving, setLeaving] = useState(null)
  const rowMoves = useRef(new Map())
  const wrapperRef = useRef(null)
  const bodyRef = useRef(null)
  const reduced = useReducedMotion(wrapperRef)

  const win = useWindowedRows({
    enabled: rows.length > WINDOW_THRESHOLD,
    rows,
    estimate: 36,
    wrapperRef,
    bodyRef,
    scrollY: true,
  })
  const visible = win.windowed ? rows.slice(win.start, win.end) : rows

  const rowIds = rows.map((r) => r.id)
  const activeId = rowIds.includes(focusId)
    ? focusId
    : rowIds.includes(selectedId)
      ? selectedId
      : rowIds[0] || null
  // Pencereli çizimde sekme durağı (etkin satır) pencere dışına düşse de bağlı kalır.
  const activeAt = win.windowed ? rowIds.indexOf(activeId) : -1
  const heldRow =
    win.windowed && activeAt >= 0 && (activeAt < win.start || activeAt >= win.end)
      ? rows[activeAt]
      : null

  useEffect(() => {
    if (!newLink) return undefined
    const timer = setTimeout(() => setNewLink(null), sure(motionDuration(320)))
    return () => clearTimeout(timer)
  }, [newLink])

  // Odak isteği (klavye gezintisi, taşıma sonrası): satır çizilince odaklanır.
  useEffect(() => {
    const id = pendingFocus.current
    if (!id) return
    const el = rowEls.current.get(id)
    if (el) {
      el.focus()
      pendingFocus.current = null
    }
  })

  // Veri yenilendiğinde hareketi kesme. Pencereleme açıldığında ölçüleri etkilemesin.
  useLayoutEffect(() => {
    const moves = rowMoves.current
    return () => {
      for (const { animation } of moves.values()) animation.cancel()
      moves.clear()
    }
  }, [reduced, win.windowed])

  useLayoutEffect(() => {
    const previous = prevTops.current
    const before = previous?.tops
    const next = new Map()
    for (const { key, id } of rows)
      next.set(key, win.windowed ? undefined : rowEls.current.get(id)?.offsetTop)
    prevTops.current = { tops: next, rows, narrowed, windowed: win.windowed }
    if (reduced || !motionAllowed()) {
      setLeaving(null)
      if (bodyRef.current) delete bodyRef.current.dataset.ptFilter
      for (const el of rowEls.current.values()) delete el.dataset.ptBranch
      return
    }
    if (!before) return
    const filtering = narrowed !== previous.narrowed
    // The virtualizer measures neighbouring row tops on every render. Keep
    // those positions stable even when filtering crosses its size threshold.
    if (filtering && (win.windowed || previous.windowed)) {
      setLeaving(null)
      if (bodyRef.current) bodyRef.current.dataset.ptFilter = narrowed ? 'main' : 'all'
      return
    }
    const wrapper = wrapperRef.current
    const top = wrapper?.scrollTop || 0
    const height = wrapper?.clientHeight || 0
    const inView = (y) => y + 40 > top && y < top + height
    if (filtering) {
      const slots = []
      if (narrowed && typeof wrapper?.animate === 'function') {
        for (const row of previous.rows) {
          const y = before.get(row.key)
          if (!next.has(row.key) && inView(y)) slots.push({ row, top: y })
          if (slots.length >= 32) break
        }
      }
      setLeaving(slots.length ? slots : null)
    }
    const moves = rowMoves.current
    let entered = 0
    for (const { key, id } of rows) {
      const el = rowEls.current.get(id)
      if (!el) continue
      if (!before.has(key)) {
        if (filtering && entered < 32 && inView(next.get(key))) {
          el.dataset.ptBranch = 'restore'
          entered++
        } else if (!filtering && entered < 16) {
          el.dataset.ptBranch = String(Math.min(entered++, 4))
        }
        continue
      }
      if (win.windowed || before.get(key) == null || !el.animate) continue
      let delta = before.get(key) - next.get(key)
      if (!delta) continue
      // Hızlı aç/kapa sırasında kalan uzaklığı da hesaba kat.
      const prior = moves.get(el)
      if (prior) {
        const progress = prior.animation.effect?.getComputedTiming()?.progress ?? 0
        delta += prior.delta * (1 - progress)
        prior.animation.cancel()
        moves.delete(el)
      }
      if (filtering && !inView(before.get(key)) && !inView(next.get(key))) continue
      if (Math.abs(delta) < 1 || Math.abs(delta) > (filtering ? height : 180) || moves.size >= 32)
        continue
      const delay = filtering && narrowed ? 140 : 0
      const animation = el.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: 'none' }],
        {
          duration: motionDuration(filtering ? FILTER_MS - delay : ENTER_MS),
          delay: motionDuration(delay),
          fill: 'backwards',
          easing: filtering ? 'cubic-bezier(.32,0,.22,1)' : 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        },
      )
      if (!animation) continue
      moves.set(el, { animation, delta })
      const release = () => {
        if (moves.get(el)?.animation === animation) moves.delete(el)
      }
      animation.onfinish = release
      animation.oncancel = release
    }
  }, [rows, win.windowed, reduced, narrowed])

  // Dışarıdan seçilen (arama, panel, yol) satır görünür kılınır: üstleri sayfada açılmıştır, satır
  // çizilince kaydırılır (pencereli listede sanal yer ayarlanır).
  useEffect(() => {
    if (selectedId !== lastSel.current) {
      lastSel.current = selectedId
      if (selectedId) revealRef.current = selectedId
    }
    const id = revealRef.current
    if (!id) return
    const i = rowIds.indexOf(id)
    if (i < 0) return
    revealRef.current = null
    if (win.windowed) win.revealIndex?.(i)
    else rowEls.current.get(id)?.scrollIntoView?.({ block: 'nearest' })
  })
  // Odak isteği (arama Enter, silme sonrası).
  useEffect(() => {
    if (focusTarget?.id) focusReq.current = focusTarget.id
  }, [focusTarget])
  useEffect(() => {
    const id = focusReq.current
    if (!id || !rowIds.includes(id)) return
    focusReq.current = null
    focusRow(id)
  })

  const focusRow = (id) => {
    if (!id) return
    pendingFocus.current = id
    setFocusId(id)
    win.revealIndex?.(rowIds.indexOf(id))
  }

  const runMove = (id, r) => {
    if (!r?.valid) return
    const name = tree.byId.get(id)?.name || ''
    // Yalnız başarılı taşıma duyurulur (sunucu reddederse hata bildirimi zaten çıkar).
    Promise.resolve(tree.move(id, { parentId: r.parentId, index: r.index })).then(
      (ok) => {
        if (ok !== false) setAnnounce(t('ptp.l.moved', { name }))
      },
      () => {},
    )
  }

  const startRename = (row) => {
    if (!canEdit) return
    skipBlur.current = false
    setRenaming({ id: row.id, draft: row.item.name || '', error: '', busy: false })
  }
  const finishRename = (refocus) => {
    const id = renaming?.id
    skipBlur.current = true
    setRenaming(null)
    if (refocus && id) focusRow(id)
  }
  const commitRename = async (refocus = true) => {
    const r = renaming
    if (!r || r.busy) return
    const name = r.draft.trim()
    const current = tree.byId.get(r.id)?.name || ''
    if (!name) {
      setRenaming({ ...r, error: t('ptp.err.nameRequired') })
      return
    }
    if (name === current) {
      finishRename(refocus)
      return
    }
    setRenaming({ ...r, busy: true, error: '' })
    try {
      await tree.update(r.id, { name }, { inline: true })
      finishRename(refocus)
    } catch (err) {
      setRenaming({ ...r, busy: false, error: errorText(err, t, t('form.saveError')) })
    }
  }

  const onRowKeyDown = (e, row, i) => {
    if (e.target !== e.currentTarget) return
    const { key } = e
    if (e.altKey && canMove && key.startsWith('Arrow')) {
      const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'indent', ArrowLeft: 'outdent' }[
        key
      ]
      e.preventDefault()
      const r = keyboardMove(tree, row.id, dir, partTree)
      if (r?.valid) {
        if (dir === 'indent' && !expandedIds?.has(r.parentId)) onToggle?.(r.parentId)
        pendingFocus.current = row.id
        runMove(row.id, r)
      }
      return
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const go = (k) => focusRow(rows[Math.min(rows.length - 1, Math.max(0, k))]?.id)
    if (key === 'ArrowDown') {
      e.preventDefault()
      go(i + 1)
    } else if (key === 'ArrowUp') {
      e.preventDefault()
      go(i - 1)
    } else if (key === 'Home') {
      e.preventDefault()
      go(0)
    } else if (key === 'End') {
      e.preventDefault()
      go(rows.length - 1)
    } else if (key === 'ArrowRight') {
      e.preventDefault()
      if (!row.hasKids) return
      if (!expandedIds?.has(row.id)) onToggle?.(row.id)
      else go(i + 1)
    } else if (key === 'ArrowLeft') {
      e.preventDefault()
      if (row.hasKids && expandedIds?.has(row.id)) onToggle?.(row.id)
      else if (row.parentId) focusRow(row.parentId)
    } else if (key === 'Enter' || key === ' ') {
      e.preventDefault()
      onSelect?.(row.id)
    } else if (key === 'F2') {
      e.preventDefault()
      startRename(row)
    }
  }

  // --- Sürükle-bırak ---------------------------------------------------------------------
  const clearDrag = () => {
    dragId.current = null
    setDraggingId(null)
    setHint(null)
    setDocHover(null)
  }
  const onDragStart = (e, row) => {
    if (!canMove || renaming) {
      e.preventDefault()
      return
    }
    dragId.current = row.id
    setDraggingId(row.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData(ITEM_MIME, row.id)
    e.dataTransfer.setData('text/plain', row.item.name || '')
  }
  const onDragOver = (e, row) => {
    if (hasDocumentDrag(e)) {
      if (!canEdit) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'link'
      setDocHover(row.id)
      return
    }
    if (!canMove || !dragId.current) return
    const zone = zoneOf(e.clientY, e.currentTarget.getBoundingClientRect())
    const r = resolveMove(tree, dragId.current, row.id, zone)
    if (r.valid) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
    }
    const show = r.reason !== 'noop' && r.reason !== 'self'
    setHint((prev) => {
      if (!show) return prev === null ? prev : null
      return prev && prev.id === row.id && prev.zone === zone && prev.valid === r.valid
        ? prev
        : { id: row.id, zone, valid: r.valid }
    })
  }
  const onDragLeave = (e, row) => {
    if (e.currentTarget.contains(e.relatedTarget)) return
    setHint((h) => (h?.id === row.id ? null : h))
    setDocHover((d) => (d === row.id ? null : d))
  }
  const onDrop = (e, row) => {
    if (hasDocumentDrag(e)) {
      if (!canEdit) return
      e.preventDefault()
      const docId = e.dataTransfer.getData(DOCUMENT_MIME)
      clearDrag()
      if (docId && !(tree.docIdsOf(row.id) || []).includes(docId)) {
        if (motionAllowed()) setNewLink({ rowId: row.id, docId })
        quiet(tree.linkDocuments(row.id, [docId]))
      }
      return
    }
    const id = dragId.current
    if (!id) return
    e.preventDefault()
    const zone = zoneOf(e.clientY, e.currentTarget.getBoundingClientRect())
    const r = resolveMove(tree, id, row.id, zone)
    clearDrag()
    if (!r.valid) return
    if (zone === 'inside' && row.hasKids && !expandedIds?.has(row.id)) onToggle?.(row.id)
    runMove(id, r)
  }

  if (rows.length === 0)
    return (
      <div data-testid="ptp-list-empty">
        <EmptyState title={t('ptp.l.empty')} illustration="box" />
      </div>
    )

  const renderRow = (row, held = false) => {
    const { item, depth } = row
    const expanded = row.hasKids && expandedIds?.has(row.id)
    const selected = row.id === selectedId
    const dim = searchMatches && !searchMatches.has(row.id)
    const docs = (tree.docIdsOf(row.id) || [])
      .map((id) => (tree.documents || []).find((d) => d.id === id))
      .filter(Boolean)
    const rest = docs.slice(MAX_VISIBLE_CHIPS)
    const linkedId = newLink?.rowId === row.id ? newLink.docId : null
    const h = hint?.id === row.id ? hint : null
    const rn = renaming?.id === row.id ? renaming : null
    return (
      <div
        key={row.key}
        {...actionTarget}
        aria-keyshortcuts="Shift+F10"
        ref={(el) => {
          if (held) return
          if (el) rowEls.current.set(row.id, el)
          else rowEls.current.delete(row.id)
        }}
        role="treeitem"
        aria-level={depth}
        aria-posinset={row.posInSet}
        aria-setsize={row.setSize}
        aria-selected={selected}
        aria-expanded={row.hasKids ? Boolean(expanded) : undefined}
        aria-label={[item.partNo, item.name].filter(Boolean).join(' ')}
        data-row-id={row.id}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) delete event.currentTarget.dataset.ptBranch
        }}
        data-drop={h ? h.zone : undefined}
        data-valid={h ? String(h.valid) : undefined}
        data-doc-drop={docHover === row.id ? 'true' : undefined}
        data-dragging={draggingId === row.id ? 'true' : undefined}
        tabIndex={row.id === activeId ? 0 : -1}
        draggable={canMove && !rn}
        onClick={(e) => {
          if (!e.currentTarget.contains(e.target) || e.target.closest('button,[role="menu"]'))
            return
          setFocusId(row.id)
          onSelect?.(row.id)
        }}
        onKeyDown={(e) => {
          actionTarget.onKeyDown(e)
          if (!e.defaultPrevented) onRowKeyDown(e, row, rows.indexOf(row))
        }}
        onDragStart={(e) => onDragStart(e, row)}
        onDragEnd={clearDrag}
        onDragOver={(e) => onDragOver(e, row)}
        onDragLeave={(e) => onDragLeave(e, row)}
        onDrop={(e) => onDrop(e, row)}
        style={{ gridTemplateColumns: COLUMNS }}
        className={`ptp-row ptp-cells ui-focus grid min-h-[36px] cursor-default items-center gap-x-3 border-b border-ui-line text-[13px] ${
          selected ? 'bg-ui-accent-soft' : 'hover:bg-ui-surface-2'
        } ${dim ? 'opacity-40' : ''}`}
      >
        <span className="ptp-row-ring" aria-hidden="true" />
        <span className="truncate font-mono text-xs tabular-nums text-ui-text-2">
          {item.partNo || '—'}
        </span>
        <div
          className="flex min-w-0 items-center gap-1"
          style={{ paddingLeft: (depth - 1) * INDENT_PX }}
        >
          {row.hasKids ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={t(expanded ? 'ptp.l.collapse' : 'ptp.l.expand')}
              onClick={(e) => {
                e.stopPropagation()
                onToggle?.(row.id)
              }}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3"
            >
              <IconChevron size={14} className={`ptp-chevron ${expanded ? 'rotate-90' : ''}`} />
            </button>
          ) : (
            <span className="inline-block h-6 w-6 shrink-0" aria-hidden="true" />
          )}
          {rn ? (
            <span className="min-w-0 flex-1">
              <input
                autoFocus
                aria-label={t('ptp.l.rename')}
                aria-invalid={rn.error ? true : undefined}
                value={rn.draft}
                disabled={rn.busy}
                maxLength={200}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setRenaming({ ...rn, draft: e.target.value, error: '' })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    finishRename(true)
                  } else if (e.key === 'Enter') {
                    e.preventDefault()
                    commitRename()
                  }
                }}
                onBlur={() => {
                  if (skipBlur.current) {
                    skipBlur.current = false
                    return
                  }
                  commitRename(false)
                }}
                className={`ui-focus h-7 w-full rounded border bg-ui-surface px-1.5 text-[13px] text-ui-text ${
                  rn.error ? 'border-ui-err' : 'border-ui-field'
                }`}
              />
              {rn.error && (
                <span role="alert" className="block text-xs font-medium text-ui-err">
                  {rn.error}
                </span>
              )}
            </span>
          ) : (
            <span
              className="min-w-0 flex-1 truncate font-medium text-ui-text"
              onDoubleClick={() => startRename(row)}
            >
              {item.name}
            </span>
          )}
        </div>
        <span>
          <Badge>{tree.levelName(depth)}</Badge>
        </span>
        <span className="flex min-w-0 items-center gap-1 overflow-hidden">
          {docs.slice(0, MAX_VISIBLE_CHIPS).map((d) => (
            <a
              key={d.id}
              href={docHref ? docHref(d.id) : '#'}
              tabIndex={-1}
              title={d.title}
              aria-label={t('pt.card.openDoc', { code: d.code || d.title })}
              data-testid={`ptp-chip-${row.id}-${d.id}`}
              draggable={false}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onOpenDoc?.(d.id)
              }}
              className={`ui-focus relative inline-flex h-5 max-w-[6.5rem] shrink-0 items-center truncate rounded bg-ui-surface-3 px-1.5 font-mono text-xs text-ui-text-2 hover:bg-ui-surface-2 ${
                linkedId === d.id ? 'ptp-chip-pop' : ''
              }`}
            >
              {d.code}
            </a>
          ))}
          {rest.length > 0 && (
            <span
              title={t('ptp.l.moreDocs', { list: rest.map((d) => d.code).join(', ') })}
              className={`inline-flex h-5 shrink-0 items-center rounded bg-ui-surface-3 px-1.5 text-xs font-semibold text-ui-text-2 ${
                linkedId && rest.some((d) => d.id === linkedId) ? 'ptp-chip-pop' : ''
              }`}
            >
              +{rest.length}
            </span>
          )}
        </span>
        <span className="text-right text-xs tabular-nums text-ui-text-2">
          {item.requirementCount > 0 ? item.requirementCount : '—'}
        </span>
        {!rn && !held && (
          <ContextActions
            label={[item.partNo, item.name].filter(Boolean).join(' · ')}
            items={partActions(
              row.id,
              { tree: partTree, expanded: expandedIds, onToggle, ...partCommands },
              t,
            )}
            className="sticky right-0 justify-self-end bg-ui-surface"
            testId={`pt-list-menu-${row.id}`}
          />
        )}
      </div>
    )
  }

  return (
    <div
      ref={wrapperRef}
      className="ptp-list relative max-h-full min-h-0 overflow-auto"
      data-testid="ptp-list"
    >
      <div
        aria-hidden="true"
        style={{ gridTemplateColumns: COLUMNS }}
        className="ptp-cells sticky top-0 z-10 grid min-h-[36px] items-center gap-x-3 border-b border-ui-line bg-ui-surface text-xs font-semibold text-ui-text-3"
      >
        <span>{t('ptp.l.col.stock')}</span>
        <span>{t('ptp.l.col.name')}</span>
        <span>{t('ptp.l.col.level')}</span>
        <span>{t('ptp.l.col.docs')}</span>
        <span className="text-right">{t('ptp.l.col.reqs')}</span>
      </div>
      <div
        ref={bodyRef}
        role="tree"
        aria-label={t('ptp.l.aria')}
        aria-multiselectable="false"
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) delete event.currentTarget.dataset.ptFilter
        }}
      >
        {win.windowed && (
          <div role="presentation" data-win-spacer="top" style={{ height: win.topPad }} />
        )}
        {heldRow && (
          <div role="presentation" className="sr-only" data-win-held="true">
            {renderRow(heldRow, true)}
          </div>
        )}
        {visible.map((r) => renderRow(r))}
        {win.windowed && (
          <div role="presentation" data-win-spacer="bottom" style={{ height: win.bottomPad }} />
        )}
      </div>
      {leaving && narrowed && !reduced && !win.windowed && (
        <LeavingParts slots={leaving} levelName={tree.levelName} onDone={setLeaving} />
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {announce}
      </div>
    </div>
  )
}
