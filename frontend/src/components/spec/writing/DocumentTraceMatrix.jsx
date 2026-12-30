import { memo, useMemo, useRef } from 'react'
import '../../../styles/interactionDetails.css'
import { useLang } from '../../../context/LanguageContext.jsx'
import { SPEC_BOX } from '../WritingLayout.jsx'
import {
  documentTraceMatrix,
  sgdTraceCode,
  traceHeadingId,
  traceMatrixTitle,
} from '../../../../../backend/src/documentTraceMatrix.js'

const linked = (index, id) => {
  const links = id && index.get(id)
  return Boolean(links?.parents.length || links?.children.length)
}

/**
 * Tablonun yeri, çizilmeyecekse null. Şablonu istemiyorsa ve izlenebilirlik başlığı yoksa tablo
 * yalnız bağlı madde varken çizilir. Bağlar daha gelmediyse (`linkIndex` yok) beklenir.
 */
export function documentTracePlacement(doc, nodes, wordTable, linkIndex) {
  if (!doc) return null
  const sgd = doc.purposeKey === 'tdk15'
  const tdk21 = doc.purposeKey === 'tdk21'
  if (!sgd && !tdk21 && wordTable === 'methods') return null
  // Prefer a visible bound heading even if its title has been edited.
  const id = doc.purposeGuide?.find((s) => s.key === 'izlenebilirlik')?.nodeId
  const bound = id && nodes.some((n) => n.kind === 'heading' && n.id === id)
  const headingId = bound ? id : traceHeadingId(nodes)
  if (tdk21) {
    return nodes.some((n) => n.kind === 'testItem' && n.testCaseId)
      ? { headingId, tdk21: true }
      : null
  }
  if (sgd && bound) return { headingId, sgd }
  if (doc.purposeKey && !sgd && !headingId) return null
  const items = nodes.filter((n) => n.kind === 'requirement' && n.requirementId)
  if (!items.length) return null
  if (!sgd && !headingId && !(linkIndex && items.some((n) => linked(linkIndex, n.requirementId))))
    return null
  return { headingId, sgd }
}

/** `framed`: doküman sayfasındaki kutu. Çıktıda çerçevesizdir. */
function DocumentTraceMatrix({ placement, nodes, linkIndex, reqById, testById, framed = false }) {
  const { lang, t } = useLang()
  const { tables, note, names } = useMemo(() => {
    const items = []
    // Tabloda görünen kod → madde adı.
    const names = new Map()
    const name = (code, title) => code && title && names.set(code, title)
    for (const n of nodes) {
      if (placement.tdk21) {
        if (n.kind !== 'testItem') continue
        const test = testById.get(n.testCaseId)
        if (!test?.text_id) continue
        const parents = (linkIndex.get(test.id)?.parents || [])
          .filter((x) => x.kind === 'requirement')
          .map((x) => reqById.get(x.node.id))
        name(test.text_id, test.title)
        for (const parent of parents) name(parent?.text_id, parent?.title)
        items.push({ code: test.text_id, addressed: parents.map((parent) => parent?.text_id) })
        continue
      }
      if (n.kind !== 'requirement') continue
      const row = reqById.get(n.requirementId)
      const trace = linkIndex.get(n.requirementId)
      if (!row?.text_id || !trace) continue
      const displayCode = placement.sgd ? sgdTraceCode(row.text_id, row.attributes) : row.text_id
      for (const { node } of [...trace.parents, ...trace.children])
        name(node.text_id, (reqById.get(node.id) || testById.get(node.id) || node).title)
      name(displayCode, row.title)
      items.push({
        code: row.text_id,
        displayCode,
        up: trace.parents.map((x) => x.node.text_id),
        down: trace.children.map((x) => x.node.text_id),
        traceSuspect: trace.parents.some((x) => x.suspect) || trace.children.some((x) => x.suspect),
      })
    }
    return { ...documentTraceMatrix(items, lang, placement), names }
  }, [nodes, linkIndex, reqById, testById, lang, placement])
  const title = traceMatrixTitle(lang)
  const matrix = useRef(null)
  const opposite = useMemo(() => {
    if (!framed) return []
    // Match the pair, not just a code which may occur in dozens of rows.
    const pairs = new Map()
    const indices = [[], []]
    tables[0]?.rows.forEach(([from, to], i) => {
      const key = JSON.stringify([from, to])
      if (!pairs.has(key)) pairs.set(key, [])
      pairs.get(key).push(i)
    })
    tables[1]?.rows.forEach(([to, from], i) => {
      const peer = pairs.get(JSON.stringify([from, to]))?.pop()
      if (peer != null) {
        indices[0][peer] = i
        indices[1][i] = peer
      }
    })
    return indices
  }, [framed, tables])
  const filled = tables.some(({ rows }) => rows.length > 0)
  if (!filled && (!placement.headingId || !note)) return null
  const pad = framed ? 'py-1.5 pr-4 leading-6 last:pr-0' : 'p-2'
  const follow = (event, table, index, column) => {
    const section = matrix.current
    const target = section.querySelectorAll('table')[1 - table]?.tBodies[0]?.rows[index]
    const button = target?.cells[1 - column]?.querySelector('button')
    if (!button) return
    section
      .querySelectorAll('[data-trace-match]')
      .forEach((row) => row.removeAttribute('data-trace-match'))
    event.currentTarget.closest('tr').dataset.traceMatch = 'source'
    target.dataset.traceMatch = 'target'
    button.focus({ preventScroll: true })
    button.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' })
  }
  const cell = (code, table, index, column) => (
    <td className={pad}>
      {index != null ? (
        <button
          type="button"
          className="gx-trace-id ui-focus font-mono"
          title={tables[1 - table].caption}
          aria-label={code + ' · ' + tables[1 - table].caption}
          onClick={(event) => follow(event, table, index, column)}
        >
          {code}
        </button>
      ) : (
        <span className="font-mono">{code}</span>
      )}
      {names.has(code) && ` ${names.get(code)}`}
    </td>
  )
  return (
    <section
      ref={matrix}
      aria-label={title}
      className={
        framed
          ? `${SPEC_BOX} space-y-4 !pb-3`
          : 'spec-column mx-auto my-4 max-w-[880px] space-y-3 text-sm'
      }
    >
      {!placement.headingId && (
        <h2 className={framed ? 'text-[15px] font-semibold leading-6' : 'text-base font-semibold'}>
          {title}
        </h2>
      )}
      {(filled ? tables : []).map(({ caption, headers, rows }, table) => (
        <table
          key={caption}
          className="w-full table-fixed border-collapse text-left [overflow-wrap:anywhere]"
        >
          <caption className="pb-1 text-left font-semibold">{caption}</caption>
          <thead>
            <tr
              className={`border-b border-ui-line text-xs text-ui-text-2 ${framed ? '' : 'bg-ui-surface-2'}`}
            >
              {headers.map((header, i) => (
                <th key={i} scope="col" className={framed ? `${pad} font-medium` : pad}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([from, to], i) => {
              const target = opposite[table]?.[i]
              return (
                <tr
                  key={JSON.stringify([i, from, to])}
                  className={`border-b border-ui-line ${framed ? 'align-top last:border-b-0' : ''}`}
                >
                  {cell(from, table, target, 0)}
                  {cell(to, table, target, 1)}
                </tr>
              )
            })}
          </tbody>
        </table>
      ))}
      {note && <p className="text-ui-text-2">{note}</p>}
      {filled && !placement.headingId && !placement.sgd && !placement.tdk21 && (
        <p className="text-xs text-ui-text-2">{t('spec.trace.auto')}</p>
      )}
    </section>
  )
}

export default memo(DocumentTraceMatrix)
