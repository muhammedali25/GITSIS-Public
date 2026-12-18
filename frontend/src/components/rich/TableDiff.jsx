// ============================================================================
//  TableDiff.jsx — Hücre düzeyi tablo farkı (Aşama 6, sözleşme 14 §2.6 `fields[].tables`):
//  [{ index, status, caption, rows: [{ status: eq|changed|added|removed, cells: [{ status, text, ops }] }] }].
//  Renk tek başına değildir: satırın başında durum simgesi + gizli metin; değişen hücrede kelime farkı
//  (<ins> altı çizili, <del> üstü çizili), eklenen / çıkarılan satır ayrı etiketli. Metin düz metin
//  olarak çizilir (HTML değil).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

const ROW_TONE = {
  added: 'bg-ui-ok-bg',
  removed: 'bg-ui-err-bg',
  changed: 'bg-ui-warn-bg',
  eq: '',
}
const ROW_GLYPH = { added: '+', removed: '−', changed: '≠', eq: '' }
const INS = 'rounded-sm px-0.5 text-ui-ok underline decoration-2 underline-offset-2'
const DEL = 'rounded-sm px-0.5 text-ui-err line-through decoration-2'

function Cell({ c }) {
  if (c.status === 'changed' && Array.isArray(c.ops) && c.ops.length)
    return (
      <>
        {c.ops.map((o, i) =>
          o.op === 'ins' ? (
            <ins key={i} className={INS}>
              {o.text}
            </ins>
          ) : o.op === 'del' ? (
            <del key={i} className={DEL}>
              {o.text}
            </del>
          ) : (
            <span key={i}>{o.text}</span>
          ),
        )}
      </>
    )
  if (c.status === 'removed') return <del className={DEL}>{c.text}</del>
  if (c.status === 'added') return <ins className={INS}>{c.text}</ins>
  return <span>{c.text}</span>
}

function CellStructure({ structure, t }) {
  if (!structure?.from || !structure.to) return null
  const { from, to } = structure
  const roles = (cell) => t(`p7.tablediff.cell.${cell.header ? 'header' : 'data'}`)
  return (
    <span className="mt-1 block space-y-0.5 text-xs font-medium text-ui-text-2">
      {from.colspan !== to.colspan && (
        <span className="block">
          {t('p7.tablediff.colspan', { from: from.colspan, to: to.colspan })}
        </span>
      )}
      {from.rowspan !== to.rowspan && (
        <span className="block">
          {t('p7.tablediff.rowspan', { from: from.rowspan, to: to.rowspan })}
        </span>
      )}
      {from.header !== to.header && (
        <span className="block">
          {t('p7.tablediff.role', { from: roles(from), to: roles(to) })}
        </span>
      )}
    </span>
  )
}

export default function TableDiff({ tables }) {
  const { t } = useLang()
  if (!Array.isArray(tables) || tables.length === 0) return null
  return (
    <div className="mt-2 space-y-2" data-testid="table-diff">
      {tables.map((tb, ti) => (
        <figure key={tb.index ?? ti} className="rounded-md border border-ui-line">
          <figcaption className="flex flex-wrap items-center gap-2 border-b border-ui-line bg-ui-surface-2 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
            {t('p7.tablediff.table', { n: (tb.index ?? ti) + 1 })}
            {tb.caption ? <span className="font-semibold normal-case">· {tb.caption}</span> : null}
            <span data-testid="table-diff-status" className="ml-auto">
              {tb.truncated && tb.status === 'eq'
                ? t('p7.tablediff.partial')
                : t(`p7.tablediff.status.${tb.status || 'changed'}`)}
            </span>
          </figcaption>
          {(tb.structureChanged || tb.truncated) && (
            <div className="space-y-0.5 px-2 py-1 text-xs text-ui-text-2">
              {tb.structureChanged && (
                <p className="font-semibold" data-testid="table-diff-structure">
                  {t('p7.tablediff.structure')}
                </p>
              )}
              {tb.truncated && (
                <p data-testid="table-diff-truncated">
                  {t('p7.tablediff.limit', { n: tb.rowLimit })}
                </p>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <tbody>
                {(tb.rows || []).map((r, ri) => (
                  <tr
                    key={ri}
                    data-testid="table-diff-row"
                    data-status={r.status}
                    className={`border-t border-ui-line first:border-t-0 ${ROW_TONE[r.status] || ''}`}
                  >
                    <th
                      scope="row"
                      className="w-6 px-1.5 text-center text-[11px] font-bold text-ui-text-2"
                    >
                      <span aria-hidden="true">{ROW_GLYPH[r.status] || ''}</span>
                      {r.status !== 'eq' && (
                        <span className="sr-only">{t(`p7.tablediff.row.${r.status}`)}</span>
                      )}
                      {r.sectionChanged && (
                        <span className="sr-only">{t('p7.tablediff.row.sectionChanged')}</span>
                      )}
                    </th>
                    {(r.cells || []).map((c, ci) => (
                      <td
                        key={ci}
                        data-status={c.status}
                        className={`border-l border-ui-line px-2 py-1 align-top ${
                          c.status === 'changed' && r.status === 'changed' ? 'bg-ui-warn-bg/60' : ''
                        }`}
                      >
                        <Cell c={c} />
                        <CellStructure structure={c.structure} t={t} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </figure>
      ))}
    </div>
  )
}
