import { motionDuration } from '../../utils/motionTempo.js'
import { useId, useLayoutEffect, useRef } from 'react'
import { animate } from 'motion/mini'
import { useReducedMotion } from '../../hooks/useMotionValue.js'
import { canMove } from '../../utils/navigationMotion.js'
import { Button } from '../ui/index.js'
import './workbook-preview.css'

// Keep one set of real cells mounted. Stopping a running Mini animation
// commits its current position, so a quick reversal starts from that point.
function useSheetMotion(grid, free) {
  const reduced = useReducedMotion(grid)
  const previous = useRef(free)
  useLayoutEffect(() => {
    const move = previous.current !== free && !reduced && canMove()
    previous.current = free
    const players = []
    const nodes = Array.from(grid.current.children)
    for (const [index, node] of nodes.entries()) {
      const target = index
        ? { transform: 'translateY(' + (free ? 0 : -26 + (index - 1) * 15) + 'px)' }
        : {
            transform: free ? 'translateY(0px) scaleY(1)' : 'translateY(-13px) scaleY(0.3)',
            opacity: free ? 1 : 0,
          }
      if (move) {
        try {
          players.push(
            animate(node, target, {
              duration: motionDuration(0.6),
              ease: [0.22, 0.75, 0.19, 1],
              delay: index
                ? (free ? nodes.length - 1 - index : index - 1) * motionDuration(0.055)
                : 0,
            }),
          )
          continue
        } catch {
          // A browser with partial animation support still gets the final layout.
        }
      }
      Object.assign(node.style, target)
    }
    return () => players.forEach((player) => player.stop())
  }, [grid, free, reduced])
  return reduced
}

export default function WorkbookPreview({ sample, free, onChange, lang }) {
  const { labels, rows, sheetName } = sample
  const en = lang === 'en'
  const grid = useRef(null)
  const id = useId()
  const reduced = useSheetMotion(grid, free)
  const count = en
    ? rows.length + (rows.length === 1 ? ' sample row' : ' sample rows')
    : rows.length + ' örnek satır'
  const mode = free
    ? en
      ? 'One document'
      : 'Tek doküman'
    : en
      ? 'Separate requirements'
      : 'Ayrı gereksinimler'
  return (
    <section
      className="gx-workbook-preview mb-4 overflow-hidden rounded-xl border border-ui-line bg-ui-surface text-ui-text"
      data-testid="import-workbook-preview"
      data-mode={free ? 'workbook' : 'requirements'}
      data-reduced={reduced}
      aria-labelledby={id}
    >
      <div className="flex flex-wrap items-center justify-between gap-1 px-3 py-2">
        <h2 id={id} className="text-[13px] font-semibold">
          {en ? 'Workbook preview' : 'Excel önizlemesi'}
        </h2>
        <bdi className="min-w-0 truncate text-xs text-ui-text-2" data-testid="import-preview-sheet">
          {sheetName}
        </bdi>
      </div>
      <div
        ref={grid}
        role="table"
        id={id + '-rows'}
        aria-label={sheetName}
        className="border-y border-ui-line bg-ui-surface-2 px-2 py-3 text-xs tabular-nums sm:px-4"
        style={{
          '--preview-columns':
            labels.length === 3 ? '28% 44% 28%' : 'repeat(' + labels.length + ', minmax(0, 1fr))',
        }}
      >
        <div role="row" className="gx-workbook-columns">
          {labels.map((label, i) => (
            <span key={i} role="columnheader" dir="auto" title={label}>
              {label}
            </span>
          ))}
        </div>
        {rows.map((cells, index) => (
          <div role="row" className="gx-workbook-row" key={index} data-testid="import-preview-row">
            {cells.map((text, i) => (
              <span role="cell" key={i} dir="auto" title={text}>
                {text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <output className="text-xs text-ui-text-2" aria-live="polite" aria-atomic="true">
          {mode} · {count}
        </output>
        <Button
          type="button"
          className="min-h-10"
          aria-controls={id + '-rows'}
          data-testid="import-preview-toggle"
          onClick={() => onChange(free ? 'requirement' : 'text')}
        >
          {free
            ? en
              ? 'Split into items'
              : 'Maddelere ayır'
            : en
              ? 'Import as one document'
              : 'Tek doküman olarak al'}
        </Button>
      </div>
    </section>
  )
}
