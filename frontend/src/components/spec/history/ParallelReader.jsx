import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { getHistoryComparison } from '../../../services/documentHistoryService.js'
import { prefersReducedMotion, subscribeMotion } from '../../../utils/motion.js'
import { Button } from '../../ui/index.js'
import { IconArrowLeft, IconArrowRight, IconArrowUp, IconArrowDown } from '../../common/Icons.jsx'
import useHistoryRequest from './useHistoryRequest.js'
import { HistoryStatus } from './HistoryStatus.jsx'
import { DiagramNotice } from '../../baselines/DiagramComparison.jsx'
import { insertedValue, useDeltaMotion } from './versionMotion.jsx'
import { parallelLayout } from './parallelLayout.js'
import './parallelMoves.css'
import { translate } from '../../../i18n/translate.js'

const colors = {
  added: 'text-ui-ok',
  removed: 'text-ui-err',
  moved: 'text-ui-accent-soft-fg',
  changed: 'text-ui-warn',
}
function marked(text, delta, left) {
  if (!delta) return text
  return delta.map(({ op, text }, i) => {
    if (op === 'eq') return text
    if (op === 'del' && left)
      return (
        <del key={i} className="gs-diff-piece rounded-sm bg-ui-err-bg text-ui-err">
          {text}
        </del>
      )
    if (op === 'ins' && !left)
      return (
        <ins key={i} className="gs-diff-piece rounded-sm bg-ui-ok-bg text-ui-ok">
          {insertedValue(delta, i)}
        </ins>
      )
    return null
  })
}
// Observe the tips, not the curve's bounding box. The middle of a long move
// can fill the reader while both ends are still outside the visible area.
function useMoveTrace(list, header, links) {
  useLayoutEffect(() => {
    if (!links.length || !list.current || typeof IntersectionObserver === 'undefined') return
    const root = list.current.closest('[data-gs-history-scroll]')
    const toolbar = header.current
    const tips = list.current.querySelectorAll('[data-move-tip]')
    const visible = new Set()
    const shownTogether = new Set()
    let observer
    let inset

    function observe() {
      const height = root && toolbar ? toolbar.offsetHeight : 0
      if (height === inset) return
      inset = height
      observer?.disconnect()
      observer = new IntersectionObserver(
        (entries, source) => {
          if (source !== observer) return
          const changed = new Set()
          for (const { target, isIntersecting, intersectionRatio } of entries) {
            if (isIntersecting && intersectionRatio >= 1) visible.add(target)
            else visible.delete(target)
            changed.add(target.parentElement)
          }
          // A single tip can already be visible at the bottom on first load.
          // Give the full pair a pass if that first trace finished offscreen.
          const reduce = prefersReducedMotion()
          for (const curve of changed) {
            if (!curve) continue
            const start = visible.has(curve.querySelector('[data-move-tip="left"]'))
            const end = visible.has(curve.querySelector('[data-move-tip="right"]'))
            if (reduce || (!start && !end)) {
              delete curve.dataset.trace
              shownTogether.delete(curve)
              continue
            }
            if (shownTogether.has(curve)) continue
            if (start && end) shownTogether.add(curve)
            // Keep an ongoing stroke intact when the second tip enters.
            if (!curve.dataset.trace) curve.dataset.trace = start ? 'left' : 'right'
          }
        },
        { root, rootMargin: `-${height}px 0px 0px 0px`, threshold: 1 },
      )
      for (const tip of tips) observer.observe(tip)
    }
    observe()
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(observe)
    if (toolbar) resize?.observe(toolbar)
    // Cancelling a CSS animation skips animationend. Drop its trigger too,
    // otherwise turning motion back on replays an old, already visible move.
    const clearTrace = () => {
      for (const tip of tips) {
        if (tip.parentElement) delete tip.parentElement.dataset.trace
      }
    }
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const unsubscribe = subscribeMotion(clearTrace)
    media?.addEventListener?.('change', clearTrace)
    return () => {
      resize?.disconnect()
      observer?.disconnect()
      observer = null
      unsubscribe()
      media?.removeEventListener?.('change', clearTrace)
      clearTrace()
    }
  }, [list, header, links])
}

// The grid lines track the actual tops of both cells, including wrapping,
// zoom and late font changes. Scrolling moves the path with its endpoints.
function MoveLink({ link, active }) {
  const { from, to, row } = link
  const level = from === to
  const up = from > to
  const start = Math.min(from, to) + 1
  const end = Math.max(from, to) + 1
  const path = level
    ? 'M0 0 C30 100 70 100 100 0'
    : up
      ? 'M0 100 C52 100 48 0 100 0'
      : 'M0 0 C52 0 48 100 100 100'
  return (
    <div
      aria-hidden="true"
      className="gs-move-link"
      data-move={row.index}
      data-direction={level ? 'level' : up ? 'up' : 'down'}
      data-active={active}
      style={{ gridRow: start + ' / ' + (level ? end + 1 : end) }}
    >
      <span data-move-tip="left" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" focusable="false">
        <path
          d={path}
          vectorEffect="non-scaling-stroke"
          stroke="rgb(var(--ui-surface))"
          strokeWidth="6"
        />
        <path d={path} vectorEffect="non-scaling-stroke" stroke="currentColor" />
      </svg>
      <svg
        className="gs-move-trace"
        onAnimationEnd={(event) => {
          if (event.animationName === 'gs-move-draw') {
            delete event.currentTarget.parentElement.dataset.trace
          }
        }}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        fill="none"
        focusable="false"
      >
        <path d={path} vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="4" />
      </svg>
      <span data-move-tip="right" />
    </div>
  )
}

// Only explicit navigation can reposition the reader. Keep the surrounding
// document stationary and account for a wrapped sticky toolbar on narrow screens.
function revealPair(list, header, focus, endpoint) {
  const view = list?.closest('[data-gs-history-scroll]')
  const cells = list?.querySelectorAll('[data-pair="' + focus + '"]')
  const target = endpoint || (focus == null ? list : cells?.[0])
  if (!view || !header || !target) return
  const bounds = view.getBoundingClientRect()
  const row = target.getBoundingClientRect()
  const top = bounds.top + header.offsetHeight + 8
  const bottom = bounds.bottom - 8
  const last = !endpoint && cells.length > 1 ? cells[cells.length - 1].getBoundingClientRect() : row
  const edge = last.bottom - row.top <= bottom - top ? last.bottom : row.bottom
  if (focus == null || row.top < top || row.height > bottom - top) view.scrollTop += row.top - top
  else if (edge > bottom) view.scrollTop += edge - bottom
}

function MoveButton({ link, left, lang, t, reader }) {
  const { row, from, to } = link
  const current = left ? row.left.position : row.right.position
  const target = left ? row.right.position : row.left.position
  const up = left ? from > to : to > from
  const across = left ? IconArrowRight : IconArrowLeft
  const Arrow = from === to ? across : up ? IconArrowUp : IconArrowDown
  const side = t(left ? 'docHistory.right' : 'docHistory.left')
  const en = lang === 'en'
  const label = translate('spec.s.goToRow', { side, target }, en ? 'en' : 'tr')
  const id = reader.id + '-' + row.index
  const other = id + (left ? '-right' : '-left')
  return (
    <button
      type="button"
      id={id + (left ? '-left' : '-right')}
      aria-controls={other}
      title={label}
      className="gs-move-button ui-focus inline-flex items-center gap-1 rounded bg-ui-accent-soft px-1.5 font-medium tabular-nums text-ui-accent-soft-fg"
      onClick={() => reader.follow(row.index, other)}
    >
      <span>{translate('spec.s.row', { current }, en ? 'en' : 'tr')}</span>
      <span aria-hidden="true" className="inline-flex items-center">
        <Arrow size={14} />
        {target}
      </span>
      <span className="sr-only">{label}</span>
    </button>
  )
}

function Edition({ row, left, t, lang, reader }) {
  if (!row) return <div aria-hidden="true" className="gs-move-gap" />
  const link = reader.links.get(row.index)
  const line = left ? row.left : row.right
  const tint =
    row.change === 'added' ? 'bg-ui-ok-bg' : row.change === 'removed' ? 'bg-ui-err-bg' : ''
  const delta = row.delta || {}
  return (
    <div
      data-pair={row.index}
      data-edition={left ? 'left' : 'right'}
      data-move-end={link ? row.index : undefined}
      data-active={reader.active === row.index}
      onPointerEnter={link ? () => reader.highlight(row.index) : undefined}
      onPointerLeave={link ? () => reader.highlight(null) : undefined}
      onFocus={link ? () => reader.highlight(row.index) : undefined}
      onBlur={link ? () => reader.highlight(null) : undefined}
      className={`min-w-0 space-y-1 px-3 py-2.5 text-[13px] leading-relaxed [overflow-wrap:anywhere] ${line ? tint : 'bg-ui-surface-2'} ${reader.focus === row.index ? 'ring-2 ring-inset ring-ui-accent' : ''}`}
    >
      <p className={link ? 'sr-only' : 'text-xs text-ui-text-3 sm:sr-only'}>
        {t(left ? 'docHistory.left' : 'docHistory.right')}
      </p>
      {line ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {line.section && <span className="text-ui-text-3">{line.section}</span>}
            {line.code && (
              <span className="font-mono font-semibold text-ui-accent-soft-fg">{line.code}</span>
            )}
            {link &&
              Number.isInteger(row.left.position) &&
              Number.isInteger(row.right.position) && (
                <MoveButton link={link} left={left} t={t} lang={lang} reader={reader} />
              )}
            {!line.code && !line.section && (
              <span className="text-ui-text-3">{t('spec.kind.' + line.kind)}</span>
            )}
            {row.change && (
              <span className={'ml-auto font-semibold ' + colors[row.change]}>
                {t('docHistory.' + row.change)}
                {row.moved && row.change !== 'moved' ? ' · ' + t('docHistory.moved') : ''}
              </span>
            )}
          </div>
          {line.title && <p className="font-semibold">{marked(line.title, delta.title, left)}</p>}
          {line.body && (
            <p className="whitespace-pre-wrap">{marked(line.body, delta.body, left)}</p>
          )}
          {row.change && row.change !== 'moved' && (row.right ? !left : left) && (
            <DiagramNotice
              before={row.left?.body}
              after={row.right?.body}
              fallback={
                row.change === 'changed' &&
                !delta.title &&
                !delta.body && (
                  <p className="text-xs text-ui-text-3">{t('docHistory.identicalText')}</p>
                )
              }
            />
          )}
        </>
      ) : (
        <span className="text-xs text-ui-text-3">{t('docHistory.noRow')}</span>
      )}
    </div>
  )
}

export default function ParallelReader({
  first,
  from,
  to,
  leftLabel,
  rightLabel,
  projectId,
  docId,
}) {
  const { t, lang } = useLang()
  const [only, setOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [focus, setFocus] = useState(null)
  const [highlight, setHighlight] = useState(null)
  const id = useId()
  const load = useMemo(
    () =>
      offset
        ? async (_, signal) =>
            (
              await getHistoryComparison(projectId, docId, from, to, {
                offset: 0,
                parallelOffset: offset,
                signal,
              })
            ).parallel
        : null,
    [projectId, docId, from, to, offset],
  )
  const request = useHistoryRequest(load)
  const page = offset ? request.data : first
  const list = useDeltaMotion(page)
  const header = useRef(null)
  const navigation = useRef(false)
  const { limit, total, changedIndices: indices, counts } = page || first
  const index = indices.indexOf(focus)
  const { slots, links } = useMemo(() => parallelLayout(page, only), [page, only])
  useMoveTrace(list, header, links)
  const reader = {
    id,
    focus,
    active: highlight ?? focus,
    highlight: setHighlight,
    links: new Map(links.map((link) => [link.row.index, link])),
    follow(pair, other) {
      const button = document.getElementById(other)
      if (!button || !list.current?.contains(button)) return
      setFocus(pair)
      button.focus({ preventScroll: true })
      revealPair(list.current, header.current, pair, button.closest('[data-pair]'))
    },
  }
  const navigate = (nextOffset, nextFocus) => {
    if (nextOffset === offset && nextFocus === focus && page) {
      revealPair(list.current, header.current, focus)
      return
    }
    navigation.current = true
    setHighlight(null)
    setOffset(nextOffset)
    setFocus(nextFocus)
  }
  const jump = (direction) => {
    if (!indices.length) return
    const dest =
      index === -1
        ? direction > 0
          ? (indices.find((i) => i >= offset) ?? indices[0])
          : (indices.findLast((i) => i < offset + limit) ?? indices.at(-1))
        : indices[(index + direction + indices.length) % indices.length]
    navigate(Math.floor(dest / limit) * limit, dest)
  }
  useLayoutEffect(() => {
    if (!navigation.current) return
    if (page || request.error) {
      navigation.current = false
      if (page) revealPair(list.current, header.current, focus)
      return
    }
    const interrupt = () => {
      navigation.current = false
    }
    const view = list.current?.closest('[data-gs-history-scroll]')
    const events = ['wheel', 'touchmove', 'pointerdown', 'keydown']
    for (const type of events) view?.addEventListener(type, interrupt, { passive: true })
    return () => {
      for (const type of events) view?.removeEventListener(type, interrupt)
    }
  }, [focus, page, offset, only, list, request.error])
  return (
    <section
      aria-label={t('docHistory.sideBySide')}
      className="rounded-xl border border-ui-line bg-ui-surface"
      data-testid="parallel-reader"
    >
      <div
        ref={header}
        className="sticky top-0 z-10 rounded-t-xl border-b border-ui-line bg-ui-surface shadow-e1"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
          {Object.entries(counts).map(([kind, n]) => (
            <span key={kind} className={'font-semibold ' + colors[kind]}>
              {n == null ? t('docHistory.movesUnknown') : `${t('docHistory.' + kind)} ${n}`}
            </span>
          ))}
          <label className="ml-auto flex items-center gap-1.5">
            <input
              type="checkbox"
              className="accent-ui-accent"
              checked={only}
              onChange={(e) => {
                setOnly(e.target.checked)
                if (e.target.checked && index === -1) jump(1)
                // Restoring unchanged paragraphs can push the selected move
                // far below the toolbar. Reveal it after the grid reflows.
                else if (page && reader.links.has(focus)) navigation.current = true
              }}
            />
            {t('docHistory.onlyChanges')}
          </label>
          <Button
            size="sm"
            disabled={!indices.length}
            aria-label={t('docHistory.previous')}
            title={t('docHistory.previous')}
            onClick={() => jump(-1)}
          >
            <IconArrowUp size={15} />
          </Button>
          <span aria-live="polite" className="tabular-nums">
            {index < 0 ? '–' : index + 1} / {indices.length}
          </span>
          <Button
            size="sm"
            disabled={!indices.length}
            aria-label={t('docHistory.next')}
            title={t('docHistory.next')}
            onClick={() => jump(1)}
          >
            <IconArrowDown size={15} />
          </Button>
        </div>
        <div className="grid grid-cols-2 divide-x divide-ui-line border-t border-ui-line bg-ui-surface-2 text-xs font-semibold">
          {[leftLabel, rightLabel].map((s, i) => (
            <div key={i} className="truncate px-3 py-2" title={s}>
              {s}
            </div>
          ))}
        </div>
      </div>
      <div ref={list} className="scroll-mt-32 divide-y divide-ui-line">
        <HistoryStatus
          state={request}
          loadingKey="docHistory.loadingComparison"
          errorKey="docHistory.compareError"
        />
        {page && !indices.length && (
          <p className="p-3 text-sm text-ui-text-2">{t('docHistory.noContentDiff')}</p>
        )}
        {page && !slots.length && !!indices.length && (
          <p className="p-3 text-sm text-ui-text-2">{t('docHistory.noPageDiff')}</p>
        )}
        {!!slots.length && (
          <div className={links.length ? 'gs-move-grid' : 'divide-y divide-ui-line'}>
            {slots.map(({ left, right }, i) => (
              <div
                key={`${left?.index}|${right?.index}`}
                className={
                  links.length
                    ? 'gs-move-row'
                    : 'grid divide-y divide-ui-line sm:grid-cols-2 sm:divide-x sm:divide-y-0'
                }
                style={links.length ? { gridRow: i + 1 } : undefined}
              >
                <Edition row={left} left t={t} lang={lang} reader={reader} />
                <Edition row={right} t={t} lang={lang} reader={reader} />
              </div>
            ))}
            {links.map((link) => (
              <MoveLink
                key={`${link.row.index}:${link.from}:${link.to}`}
                link={link}
                active={link.row.index === reader.active}
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-ui-line p-3 text-xs text-ui-text-3">
        <span className="mr-auto">{t('docHistory.textView')}</span>
        {total > limit && (
          <>
            <Button
              size="sm"
              disabled={!offset}
              aria-label={t('docHistory.previousPage')}
              onClick={() => navigate(offset - limit, null)}
            >
              <IconArrowLeft size={15} />
            </Button>
            {t('docHistory.compareExtent', {
              start: offset + 1,
              end: Math.min(total, offset + limit),
              total,
            })}
            <Button
              size="sm"
              disabled={offset + limit >= total}
              aria-label={t('docHistory.nextPage')}
              onClick={() => navigate(offset + limit, null)}
            >
              <IconArrowRight size={15} />
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
