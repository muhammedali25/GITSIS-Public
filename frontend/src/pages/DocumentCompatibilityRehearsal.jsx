import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { animate } from 'motion/mini'
import { Button } from '../components/ui/index.js'
import { IconAlert, IconLink } from '../components/common/Icons.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useReducedMotion } from '../hooks/useMotionValue.js'
import { prefersReducedMotion } from '../utils/motion.js'

const PAGE_SIZE = 8
const ease = [0.22, 0.74, 0.22, 1]

// Only measure on explicit view changes. Keep the actual keyed rows in normal
// flow, including when a heading or a long identifier wraps on a small screen.
function positions(root) {
  return Array.from(root.querySelectorAll('[data-node-id]'), (node) => [
    node,
    node.getBoundingClientRect(),
  ])
}

function useRehearsalMotion(root, template, page) {
  const before = useRef(null)
  const reduced = useReducedMotion(root)
  useLayoutEffect(() => {
    const first = before.current
    before.current = null
    if (!first || reduced || prefersReducedMotion()) return
    const last = positions(root.current)
    const running = new Set()
    function play(node, frames, delay) {
      const player = animate(node, frames, { duration: 0.58, delay, ease })
      function release() {
        if (!running.delete(release)) return
        player.cancel()
        node.style.removeProperty('transform')
        node.style.removeProperty('opacity')
      }
      running.add(release)
      player.finished.then(release, release)
    }
    last.forEach(([node, rect], index) => {
      const start = first.get(node)
      if (!start) return
      const x = start.left - rect.left
      const y = start.top - rect.top
      if (x || y)
        play(
          node,
          { transform: [`translate(${x}px, ${y}px)`, 'translate(0px, 0px)'] },
          index * 0.02,
        )
    })
    for (const label of root.current.querySelectorAll('h4')) {
      play(label, { opacity: [0, 1], transform: ['translateX(-9px)', 'translateX(0px)'] }, 0)
    }
    return () => running.forEach((release) => release())
  }, [root, template, page, reduced])
  return () => {
    if (!reduced && !prefersReducedMotion() && typeof root.current?.animate === 'function')
      before.current = new Map(positions(root.current))
  }
}

function buildRehearsal(preview) {
  const { document: doc, headings, sections, rehearsalRows } = preview
  const linked = sections.filter((s) => s.nodeId)
  const targets = new Map(linked.map((s, index) => [s.key, { ...s, index }]))
  const headingsOnly = doc.requirements === 0 && doc.tests === 0
  let rows = rehearsalRows
  if (headingsOnly) {
    const links = new Map(linked.map((s) => [s.nodeId, s.key]))
    rows = headings.map((h) => ({ nodeId: h.id, title: h.title, sectionKey: links.get(h.id) }))
  }
  // A legacy or incomplete response cannot support item placement. Keep the
  // original mapping controls available without substituting invented rows.
  if (!Array.isArray(rows) || !rows.length) return null
  if (!headingsOnly && rows.length !== doc.requirements + doc.tests) return null
  const sources = new Map(headings.map((h, index) => [h.id, { ...h, index }]))
  const matched = rows.filter((row) => targets.has(row.sectionKey)).length
  return { rows, targets, sources, headingsOnly, matched }
}

export default function DocumentCompatibilityRehearsal({ preview }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const id = useId()
  const root = useRef(null)
  const [template, setTemplate] = useState(false)
  const [page, setPage] = useState(0)
  const measure = useRehearsalMotion(root, template, page)
  const model = useMemo(() => buildRehearsal(preview), [preview])
  if (!model) return null

  const { rows, targets, sources, headingsOnly, matched } = model
  const start = page * PAGE_SIZE
  const visible = rows.slice(start, start + PAGE_SIZE)
  // Keep the same IDs in both views of a page. Stable order within a section
  // is the source document order returned by the preview.
  const rank = (row) => targets.get(row.sectionKey)?.index ?? targets.size
  if (template) visible.sort((a, b) => rank(a) - rank(b))
  const unmatched = rows.length - matched
  const unit = headingsOnly ? (en ? 'Headings' : 'Başlıklar') : en ? 'Items' : 'Maddeler'
  const show = en ? 'Show matches' : 'Eşleşmeyi göster'
  const previous = en ? 'Previous layout' : 'Önceki düzen'
  const untitled = en ? 'Untitled heading' : 'Adsız başlık'
  const currentLabel = headingsOnly ? unit : en ? 'No parent heading' : 'Üst başlık yok'
  const group = (row) => (template ? targets.get(row.sectionKey) : sources.get(row.headingId))

  return (
    <section
      className="dc-rehearsal"
      data-testid="dc-rehearsal"
      data-layout={template ? 'template' : 'current'}
      aria-labelledby={id}
    >
      <div className="dc-between">
        <div>
          <h3 id={id} className="font-bold">
            {en ? 'Template rehearsal' : 'Şablon provası'}
          </h3>
          <p role="status" aria-atomic="true" className="text-xs text-ui-text-2">
            {template
              ? en
                ? `${matched} matched · ${unmatched} unmatched`
                : `${matched} eşleşti · ${unmatched} eşleşmedi`
              : `${en ? 'Current grouping' : 'Mevcut düzen'} · ${unit} ${rows.length}`}
            {rows.length > PAGE_SIZE &&
              ` · ${start + 1}–${start + visible.length} / ${rows.length}`}
          </p>
        </div>
        <Button
          size="sm"
          aria-controls={`${id}-rows`}
          data-testid="dc-rehearsal-toggle"
          onClick={() => {
            measure()
            setTemplate((value) => !value)
          }}
        >
          {template ? previous : show}
        </Button>
      </div>
      <div id={`${id}-rows`} ref={root} className="dc-rehearsal-rows">
        {visible.map((row, i) => {
          const section = group(row)
          const pending = template && !section
          const label = pending
            ? en
              ? 'Unmatched'
              : 'Eşleşmeyenler'
            : section
              ? section.title || untitled
              : currentLabel
          return (
            <Fragment key={row.nodeId}>
              {(!i || group(visible[i - 1]) !== section) && (
                <h4 data-unmatched={pending}>
                  {pending ? <IconAlert size={14} /> : template && <IconLink size={14} />}
                  {!template && section && `${section.index + 1} · `}
                  {label}
                </h4>
              )}
              <div
                className="dc-rehearsal-item"
                data-node-id={row.nodeId}
                data-heading-id={row.headingId || undefined}
                data-section-key={template ? section?.key : undefined}
                data-unmatched={pending}
              >
                {row.code && <b className="font-mono">{row.code}</b>}
                <span>{row.title || (!row.code && untitled)}</span>
              </div>
            </Fragment>
          )
        })}
      </div>
      {template && unmatched > 0 && (
        <p className="mt-2 text-xs text-ui-warn">
          {en
            ? 'Unmatched entries keep their original content. No template heading is assigned to them.'
            : 'Eşleşmeyen kayıtların içeriği korunur. Bu kayıtlara bir şablon başlığı atanmaz.'}
        </p>
      )}
      {rows.length > PAGE_SIZE && (
        <div className="dc-between mt-2">
          <Button size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
            {en ? 'Previous page' : 'Önceki sayfa'}
          </Button>
          <Button
            size="sm"
            disabled={start + PAGE_SIZE >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            {en ? 'Next page' : 'Sonraki sayfa'}
          </Button>
        </div>
      )}
    </section>
  )
}
