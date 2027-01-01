import { useId, useMemo, useState } from 'react'
import { LINK_KINDS, relationLabel } from '../../utils/documentRelations.js'
import { useLang } from '../../context/LanguageContext.jsx'
import SearchSelect from '../common/SearchSelect.jsx'

const statuses = ['draft', 'inReview', 'completed', 'obsolete']
const maxDiagramNodes = 12
const maxPairDocuments = 200
const nameOf = (doc) => doc.title || doc.code
const keyOf = (a, b) => JSON.stringify(a < b ? [a, b] : [b, a])
const rel = (key) => 'ov50.relations.' + key

// For large scopes only enumerate pairs incident to the selected document.
export function connections(docs, products, links, focus) {
  const visible = new Set(docs.map((doc) => doc.id))
  const pairs = new Map()
  function pair(a, b) {
    const key = keyOf(a, b)
    if (!pairs.has(key)) pairs.set(key, { key, a, b, products: new Map(), links: [] })
    return pairs.get(key)
  }
  for (const product of products || []) {
    if (!product.id) continue
    const members = [...new Set((product.documentIds || []).filter((id) => visible.has(id)))]
    if (focus) {
      if (members.includes(focus))
        for (const other of members) {
          if (other !== focus) pair(focus, other).products.set(product.id, product.name)
        }
    } else {
      for (let i = 0; i < members.length; i++)
        for (let j = i + 1; j < members.length; j++)
          pair(members[i], members[j]).products.set(product.id, product.name)
    }
  }
  for (const link of links || []) {
    const { fromDocumentId: a, toDocumentId: b } = link
    if (a === b || !visible.has(a) || !visible.has(b) || (focus && a !== focus && b !== focus))
      continue
    pair(a, b).links.push(link)
  }
  return [...pairs.values()]
}

// Dokümanın farklı komşu sayısı. Büyük kapsamda ürün çiftleri üretilmez, yalnız bağlantılar sayılır.
function neighbourCounts(docs, products, links) {
  const degree = new Map(docs.map((doc) => [doc.id, 0]))
  const usable = docs.length <= maxPairDocuments ? products : null
  for (const { a, b } of connections(docs, usable, links, null)) {
    degree.set(a, degree.get(a) + 1)
    degree.set(b, degree.get(b) + 1)
  }
  return degree
}

function edgeText(edge, kindLabel, t) {
  const names = [...new Set(edge.links.map(kindLabel))]
  const shared = edge.products.size
  return [
    names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0],
    shared > 0 && t(rel('sharedCount'), { n: shared }),
  ]
    .filter(Boolean)
    .join(' · ')
}

function RadialDiagram({ nodes, edges, selected, onSelect, kindLabel, t }) {
  const points = new Map(
    nodes.map((doc, i) => {
      const angle = (2 * Math.PI * i) / nodes.length - Math.PI / 2
      return [
        doc.id,
        {
          x: 210 + 155 * Math.cos(angle),
          y: nodes.length === 1 ? 118 : 118 + 90 * Math.sin(angle),
        },
      ]
    }),
  )
  return (
    <svg
      viewBox="0 0 420 236"
      className="mx-auto max-h-72 w-full text-ui-text"
      role="group"
      aria-label={t(rel('network'))}
    >
      {edges.map((edge) => {
        const a = points.get(edge.a),
          b = points.get(edge.b)
        if (!a || !b) return null
        const active = selected === edge.a || selected === edge.b
        const text = edgeText(edge, kindLabel, t)
        const x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2
        return (
          <g key={edge.key} aria-hidden="true" opacity={!selected || active ? 1 : 0.24}>
            <line
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="currentColor"
              className={active ? 'text-brand-600 dark:text-brand-300' : 'text-slate-400'}
              strokeWidth={active ? 3 : 1.5}
              strokeDasharray={edge.links.length ? undefined : '5 3'}
            />
            {text && (
              <text
                x={x}
                y={y}
                textAnchor="middle"
                dy="-3"
                fontSize="12"
                fontWeight="700"
                className="fill-current stroke-white dark:stroke-slate-900"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {text}
              </text>
            )}
          </g>
        )
      })}
      {nodes.map((doc) => {
        const { x, y } = points.get(doc.id)
        const text = doc.code || nameOf(doc) || ''
        return (
          <g
            key={doc.id}
            transform={`translate(${x} ${y})`}
            onClick={() => onSelect(doc.id)}
            tabIndex={0}
            role="button"
            aria-label={nameOf(doc)}
            aria-pressed={selected === doc.id}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onSelect(doc.id)
              }
            }}
            className="ui-focus cursor-pointer"
          >
            <title>{nameOf(doc)}</title>
            <circle
              r={selected === doc.id ? 8 : 6}
              className="fill-brand-600 stroke-white dark:stroke-slate-900"
              strokeWidth="2"
            />
            <text y={y < 118 ? -10 : 18} textAnchor="middle" fontSize="12" className="fill-current">
              {text.length > 14 ? text.slice(0, 13) + '…' : text}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function StatusRings({ docs, t, onNavigate }) {
  const [status, setStatus] = useState('draft')
  const groups = Object.fromEntries(statuses.map((key) => [key, []]))
  const unknown = []
  for (const doc of docs) (statuses.includes(doc.status) ? groups[doc.status] : unknown).push(doc)
  const visibleStatuses = statuses.filter(
    (key) => key !== 'obsolete' || groups.obsolete.length > 0 || status === 'obsolete',
  )
  const id = useId()
  return (
    <section className="mt-6 border-t border-ui-line pt-4">
      <h3 className="font-semibold">{t(rel('statusTitle'))}</h3>
      <div className="my-3 flex flex-wrap gap-3">
        {visibleStatuses.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={status === key}
            aria-controls={id}
            onClick={() => setStatus(key)}
            className="ui-focus flex flex-col items-center gap-2 rounded-lg p-2 text-sm"
          >
            <span
              className={`grid h-14 w-14 place-content-center rounded-full border-4 font-bold ${status === key ? 'border-brand-600' : 'border-ui-line'}`}
            >
              {groups[key].length}
            </span>
            <span>
              {status === key && <span aria-hidden="true">✓ </span>}
              {t(rel(key))}
            </span>
          </button>
        ))}
      </div>
      <div id={id}>
        <h4 className="mb-1 text-sm font-semibold">
          {t(rel('statusList'), { status: t(rel(status)) })}
        </h4>
        {groups[status].length ? (
          <ul className="space-y-1">
            {groups[status].map((doc) => (
              <li key={doc.id}>
                <button
                  type="button"
                  className="ui-focus text-start text-ui-accent-soft-fg hover:underline"
                  onClick={() => onNavigate('spec-document', 'doc=' + encodeURIComponent(doc.id))}
                >
                  {nameOf(doc)}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t(rel('noGroup'))}</p>
        )}
      </div>
      {unknown.length > 0 && (
        <p className="mt-2">
          {t(rel('unknownStatus'))}: {unknown.length}
        </p>
      )}
    </section>
  )
}

function Relations({ docs, products, links, onNavigate }) {
  const { t } = useLang()
  const [choice, setChoice] = useState('')
  const byId = useMemo(() => new Map(docs.map((doc) => [doc.id, doc])), [docs])
  const degree = useMemo(() => neighbourCounts(docs, products, links), [docs, products, links])
  const linked = docs.filter((doc) => degree.get(doc.id) > 0)
  const allFit = linked.length <= maxDiagramNodes
  const busiest = allFit
    ? null
    : [...linked].sort(
        (a, b) =>
          degree.get(b.id) - degree.get(a.id) || (a.code || '').localeCompare(b.code || '', 'tr'),
      )[0]
  const selected = byId.has(choice) ? choice : allFit ? '' : busiest.id
  const edges = useMemo(
    () => connections(docs, products, links, allFit ? null : selected),
    [docs, products, links, selected, allFit],
  )
  const related = edges.filter(({ a, b }) => a === selected || b === selected)
  const shown = allFit
    ? linked
    : [byId.get(selected), ...related.map(({ a, b }) => byId.get(a === selected ? b : a))].slice(
        0,
        maxDiagramNodes,
      )
  const withProducts = edges.some((edge) => edge.products.size > 0)
  const unlinked = docs.length - linked.length
  const kindLabel = (link) =>
    LINK_KINDS.includes(link.kind) ? relationLabel(t, link) : t(rel('recorded'))
  return (
    <div className="min-w-0 text-sm text-ui-text">
      <h3 className="mb-3 font-semibold">{t(rel('network'))}</h3>
      <label className="flex flex-wrap items-center gap-2 font-medium">
        {t(rel('select'))}
        <SearchSelect
          className="ui-focus max-w-full rounded border border-ui-line bg-ui-surface px-2 py-1"
          value={selected}
          onChange={(e) => setChoice(e.target.value)}
        >
          {allFit && <option value="">{t(rel('all'))}</option>}
          {docs.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {nameOf(doc)}
            </option>
          ))}
        </SearchSelect>
      </label>
      {edges.length > 0 && (
        <>
          <RadialDiagram
            nodes={shown}
            edges={edges}
            selected={selected}
            onSelect={setChoice}
            kindLabel={kindLabel}
            t={t}
          />
          {withProducts && <p className="text-xs text-ui-text-2">{t(rel('legend'))}</p>}
        </>
      )}
      {!allFit && related.length + 1 > shown.length && (
        <p>{t(rel('limit'), { shown: shown.length })}</p>
      )}
      {linked.length > 0 && unlinked > 0 && <p>{t(rel('unlinked'), { n: unlinked })}</p>}
      {!Array.isArray(products) && <p>{t(rel('noProducts'))}</p>}
      {!Array.isArray(links) && <p>{t(rel('noLinks'))}</p>}
      {edges.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="my-3 w-full text-start [&_td]:p-2 [&_th]:p-2 [&_th]:text-start">
            <caption className="sr-only">{t(rel('network'))}</caption>
            <thead>
              <tr>
                {(withProducts ? ['pair', 'shared', 'links'] : ['pair', 'links']).map((key) => (
                  <th key={key} scope="col">
                    {t(rel(key))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {edges.map((edge) => {
                const { a, b } = edge
                const highlighted = a === selected || b === selected
                return (
                  <tr
                    key={edge.key}
                    className={highlighted ? 'bg-brand-50 font-semibold dark:bg-brand-950' : ''}
                  >
                    <th scope="row">
                      {nameOf(byId.get(a))} · {nameOf(byId.get(b))}
                      {highlighted && <span className="block text-xs">{t(rel('highlight'))}</span>}
                    </th>
                    {withProducts && (
                      <td>
                        {edge.products.size}{' '}
                        {Array.from(edge.products.values()).filter(Boolean).join(', ')}
                      </td>
                    )}
                    <td>
                      {edge.links.length
                        ? edge.links.map((link, i) => (
                            <div key={link.id || i}>
                              {nameOf(byId.get(link.fromDocumentId))} → {kindLabel(link)} →{' '}
                              {nameOf(byId.get(link.toDocumentId))}
                            </div>
                          ))
                        : Array.isArray(links)
                          ? t(rel('none'))
                          : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="my-3">
          {t(
            rel(linked.length ? 'selectedNone' : Array.isArray(links) ? 'noneYet' : 'noRelations'),
          )}
        </p>
      )}
      <StatusRings docs={docs} onNavigate={onNavigate} t={t} />
    </div>
  )
}

export default function OverviewRelations({ data, links, onNavigate }) {
  const { t } = useLang()
  if (!Array.isArray(data?.documents)) return <p>{t(rel('unavailable'))}</p>
  if (!data.documents.length)
    return <p>{t(rel(data.availability?.truncated ? 'limited' : 'empty'))}</p>
  return (
    <>
      {data.availability?.truncated && (
        <p className="mb-2 text-sm text-ui-text-2">{t(rel('limited'))}</p>
      )}
      <Relations
        key={JSON.stringify([data.project?.id, data.scope])}
        docs={data.documents}
        products={data.products}
        links={links ?? data.documentLinks ?? data.links}
        onNavigate={onNavigate}
      />
    </>
  )
}
