import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { getHistoryComparison } from '../../../services/documentHistoryService.js'
import { Button } from '../../ui/index.js'
import { IconArrowLeft, IconArrowRight, IconArrowUp, IconArrowDown } from '../../common/Icons.jsx'
import useHistoryRequest from './useHistoryRequest.js'
import { HistoryStatus } from './HistoryStatus.jsx'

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
        <del key={i} className="rounded-sm bg-ui-err-bg text-ui-err">
          {text}
        </del>
      )
    if (op === 'ins' && !left)
      return (
        <ins key={i} className="rounded-sm bg-ui-ok-bg text-ui-ok">
          {text}
        </ins>
      )
    return null
  })
}
function Edition({ row, left, t }) {
  const line = left ? row.left : row.right
  const tint =
    row.change === 'added' ? 'bg-ui-ok-bg' : row.change === 'removed' ? 'bg-ui-err-bg' : ''
  const delta = row.delta
  return (
    <div
      className={`min-w-0 space-y-1 px-3 py-2.5 text-[13px] leading-relaxed [overflow-wrap:anywhere] ${line ? tint : 'bg-ui-surface-2'}`}
    >
      <p className="text-xs text-ui-text-3 sm:sr-only">
        {t(left ? 'docHistory.left' : 'docHistory.right')}
      </p>
      {line ? (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {line.section && <span className="text-ui-text-3">{line.section}</span>}
            {line.code && (
              <span className="font-mono font-semibold text-ui-accent-soft-fg">{line.code}</span>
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
          {row.change === 'changed' && !delta.title && !delta.body && !left && (
            <p className="text-xs text-ui-text-3">{t('docHistory.identicalText')}</p>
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
  const { t } = useLang()
  const [only, setOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [focus, setFocus] = useState(null)
  const list = useRef(null)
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
  const { limit, total, changedIndices: indices, counts } = page || first
  const index = indices.indexOf(focus)
  const rows = (page?.rows || []).filter((r) => !only || r.change)
  const jump = (direction) => {
    if (!indices.length) return
    const dest =
      index === -1
        ? direction > 0
          ? (indices.find((i) => i >= offset) ?? indices[0])
          : (indices.findLast((i) => i < offset + limit) ?? indices.at(-1))
        : indices[(index + direction + indices.length) % indices.length]
    setOffset(Math.floor(dest / limit) * limit)
    setFocus(dest)
  }
  useEffect(() => {
    if (!page) return
    if (focus != null)
      list.current
        ?.querySelector('[data-pair="' + focus + '"]')
        ?.scrollIntoView?.({ block: 'nearest' })
    else if (offset || page !== first) list.current?.scrollIntoView?.({ block: 'start' })
  }, [focus, page, offset, first])
  return (
    <section
      aria-label={t('docHistory.sideBySide')}
      className="rounded-xl border border-ui-line bg-ui-surface"
      data-testid="parallel-reader"
    >
      <div className="sticky top-0 z-10 rounded-t-xl border-b border-ui-line bg-ui-surface shadow-e1">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
          {Object.entries(counts).map(([kind, n]) => (
            <span key={kind} className={'font-semibold ' + colors[kind]}>
              {t('docHistory.' + kind)} {n}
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
        {page && !rows.length && !!indices.length && (
          <p className="p-3 text-sm text-ui-text-2">{t('docHistory.noPageDiff')}</p>
        )}
        {rows.map((row) => (
          <div
            data-pair={row.index}
            key={row.index}
            className={`grid scroll-mt-36 divide-y divide-ui-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 ${focus === row.index ? 'ring-2 ring-inset ring-ui-accent' : ''}`}
          >
            <Edition row={row} left t={t} />
            <Edition row={row} t={t} />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-ui-line p-3 text-xs text-ui-text-3">
        <span className="mr-auto">{t('docHistory.textView')}</span>
        {total > limit && (
          <>
            <Button
              size="sm"
              disabled={!offset}
              aria-label={t('docHistory.previousPage')}
              onClick={() => {
                setFocus(null)
                setOffset(offset - limit)
              }}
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
              onClick={() => {
                setFocus(null)
                setOffset(offset + limit)
              }}
            >
              <IconArrowRight size={15} />
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
