import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useReducedMotion } from '../../hooks/useMotionValue.js'
import { IconChevron } from '../common/Icons.jsx'
import { docName, LINK_KINDS, relationLabel } from '../../utils/documentRelations.js'
import { foldLoose } from '../../utils/search.js'
import { connections } from './OverviewRelations.jsx'

const orbit = [
  [50, 11],
  [77, 22],
  [87, 50],
  [77, 78],
  [50, 89],
  [23, 78],
  [13, 50],
  [23, 22],
]
const name = (doc) => doc.code || doc.title || doc.shortCode

function Pager({ previous, next, index, total, change, partial }) {
  const digits = partial ? 5 : String(total).length * 2 + 1
  return (
    <span className="ov-orbit-pager">
      <button
        type="button"
        className="ui-focus ov-step"
        aria-label={previous}
        disabled={total < 2}
        onClick={() => change((index + total - 1) % total)}
      >
        <IconChevron size={16} className="rotate-180" />
      </button>
      <span style={{ minWidth: digits + 'ch' }}>
        {total ? index + 1 : 0}/{partial ? '—' : total}
      </span>
      <button
        type="button"
        className="ui-focus ov-step"
        aria-label={next}
        disabled={total < 2}
        onClick={() => change((index + 1) % total)}
      >
        <IconChevron size={16} />
      </button>
    </span>
  )
}

export default function ProjectConstellation({ data, title, onNavigate }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [query, setQuery] = useState('')
  const [centerId, setCenterId] = useState(null)
  const [selection, setSelection] = useState(null)
  const [page, setPage] = useState(0)
  const centerButton = useRef(null)
  const details = useRef(null)
  const restoreFocus = useRef(false)
  const reduced = useReducedMotion(details)
  const partial = data.availability?.aggregates === false || data.availability?.truncated
  const docs = useMemo(() => data.documents || [], [data.documents])
  const byId = useMemo(() => new Map(docs.map((doc) => [doc.id, doc])), [docs])
  const choices = useMemo(() => {
    const term = foldLoose(query).trim()
    return term ? docs.filter((doc) => foldLoose(docName(doc)).includes(term)) : docs
  }, [docs, query])
  const index = useMemo(() => {
    const target =
      centerId ||
      data.links?.find((link) => byId.has(link.fromDocumentId) && byId.has(link.toDocumentId))
        ?.fromDocumentId
    return Math.max(
      0,
      choices.findIndex((doc) => doc.id === target),
    )
  }, [byId, centerId, choices, data.links])
  const center = choices[index]
  const pairs = useMemo(
    () => (center?.id ? connections(docs, data.products, data.links, center.id) : []),
    [docs, data.products, data.links, center],
  )
  const pages = Math.ceil(pairs.length / orbit.length)
  const current = page < pages ? page : 0
  const visible = pairs.slice(current * orbit.length, (current + 1) * orbit.length)
  // Spread sparse pages around the center without changing the connection or tab order.
  const start = visible.length <= 2 ? 2 : visible.length === 4 ? 1 : 0
  const neighbors = visible.map((pair, i) => {
    const slot = (start + Math.round((i * orbit.length) / visible.length)) % orbit.length
    const [x, y] = orbit[slot]
    return {
      ...pair,
      doc: byId.get(pair.a === center.id ? pair.b : pair.a),
      x,
      y,
    }
  })
  const active = neighbors.find((node) => node.doc.id === selection)
  useLayoutEffect(() => {
    details.current.scrollTop = 0
    if (restoreFocus.current) {
      restoreFocus.current = false
      centerButton.current?.focus()
    }
  }, [center?.id, active?.doc.id])
  const focus = (doc) => {
    setCenterId(doc?.id || null)
    setSelection(null)
    setPage(0)
  }
  const relation = (link) => {
    const kind = LINK_KINDS.includes(link.kind)
      ? relationLabel(t, link)
      : t('ov50.relations.recorded')
    return (
      name(byId.get(link.fromDocumentId)) + ' → ' + name(byId.get(link.toDocumentId)) + ' · ' + kind
    )
  }
  return (
    <section className="ov-constellation" aria-label={title}>
      <div className="ov-orbit" data-light={Boolean(active && !reduced)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {neighbors.map(({ x, y, doc, links }) => (
            <line
              key={center.id + ':' + doc.id}
              x1="50"
              y1="50"
              x2={x}
              y2={y}
              data-selected={active?.doc === doc}
              strokeDasharray={links.length ? undefined : '4 4'}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {active && !reduced && (
            <line
              className="ov-orbit-trace"
              key={'trace-' + active.key}
              x1="50"
              y1="50"
              x2={active.x}
              y2={active.y}
              strokeDasharray={active.links.length ? undefined : '4 4'}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {center && (
          <button
            ref={centerButton}
            className="ui-focus ov-star ov-star-center"
            type="button"
            title={docName(center)}
            aria-pressed={!active}
            aria-label={docName(center)}
            onClick={() => setSelection(null)}
          >
            <span>{name(center)}</span>
          </button>
        )}
        {neighbors.map(({ doc, x, y }) => (
          <button
            type="button"
            className="ui-focus ov-star"
            key={center.id + ':' + doc.id}
            title={docName(doc)}
            aria-label={docName(doc)}
            aria-pressed={active?.doc === doc}
            style={{ left: x + '%', top: y + '%' }}
            onClick={() => setSelection(active?.doc === doc ? null : doc.id)}
          >
            <span>{name(doc)}</span>
          </button>
        ))}
      </div>
      <div className="ov-orbit-detail space-y-2 text-xs">
        <div className="ov-orbit-search flex items-center gap-2">
          <input
            type="search"
            className="input min-w-0 flex-1"
            value={query}
            aria-label={en ? 'Search documents' : 'Doküman ara'}
            data-ot-arama=""
            placeholder={en ? 'Search documents' : 'Doküman ara'}
            onChange={(event) => {
              setQuery(event.target.value)
              focus(null)
            }}
          />
          <Pager
            previous={en ? 'Previous document' : 'Önceki doküman'}
            next={en ? 'Next document' : 'Sonraki doküman'}
            index={index}
            total={choices.length}
            partial={partial}
            change={(i) => focus(choices[i])}
          />
        </div>
        <div className="flex min-h-8 items-center justify-between gap-1">
          <strong className="truncate" title={docName(center)} aria-live="polite">
            {center ? docName(center) : en ? 'No matching document' : 'Eşleşen doküman yok'}
          </strong>
          {pages > 1 && (
            <Pager
              previous={en ? 'Previous neighbors' : 'Önceki komşular'}
              next={en ? 'Next neighbors' : 'Sonraki komşular'}
              index={current}
              total={pages}
              partial={partial}
              change={(i) => {
                setSelection(null)
                setPage(i)
              }}
            />
          )}
        </div>
        <div
          ref={details}
          aria-live="polite"
          className="ui-focus ov-orbit-info"
          tabIndex={active ? 0 : undefined}
        >
          {active ? (
            <>
              <strong key={active.doc.id}>{docName(active.doc)}</strong>
              {active.links.slice(0, 3).map((link) => (
                <p key={link.id}>{relation(link)}</p>
              ))}
              {active.products.size > 0 && (
                <p>
                  {en ? 'Shared product' : 'Ortak ürün'} ·{' '}
                  {[...active.products.values()].slice(0, 3).join(', ')}
                </p>
              )}
              {(active.links.length > 3 || active.products.size > 3) && (
                <p>
                  {en
                    ? 'Up to three of each are shown.'
                    : 'Her türden en fazla üç kayıt gösterilir.'}
                </p>
              )}
            </>
          ) : (
            center &&
            (neighbors.length
              ? en
                ? 'Select a star to highlight its connection. Dashed lines indicate a shared product only.'
                : 'Bağını görmek için bir yıldız seçin. Kesik çizgi yalnızca ortak ürünü gösterir.'
              : en
                ? 'No visible relationships.'
                : 'Görünür ilişki yok.')
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-3 font-semibold text-ui-accent-soft-fg">
          {active && (
            <button
              type="button"
              className="ui-focus rounded"
              onClick={() => {
                restoreFocus.current = true
                setQuery('')
                focus(active.doc)
              }}
            >
              {en ? 'Set as center' : 'Merkeze al'}
            </button>
          )}
          {center && (
            <button
              type="button"
              className="ui-focus rounded"
              onClick={() =>
                onNavigate('spec-document', 'doc=' + encodeURIComponent((active?.doc || center).id))
              }
            >
              {en ? 'Open document' : 'Dokümanı aç'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
