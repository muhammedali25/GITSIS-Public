// ============================================================================
//  LinksPanel.jsx — Görünür bağ listesi (madde 50): araç kümesindeki düğmeyle açılan yan panel.
//  Bütün belge bağları: kaynak, tür, hedef, kapsam, şüpheli / kural uyarısı; sütun başlıklarıyla
//  sıralanır (aria-sort). Satıra tıklamak / Enter bağı seçer, haritada ortalar ve ayrıntısını açar;
//  Delete silmeyi sorar. Haritanın erişilebilir karşılığıdır (eski ekran okuyucu listesinin yerine).
// ============================================================================
import { useMemo, useState } from 'react'
import { IconClose } from '../common/Icons.jsx'
import { isPendingLink } from './mapMath.js'
import { docName, relationLabel } from '../../utils/documentRelations.js'
import { sortLinkRows } from './mapTools.js'

const COLS = ['from', 'kind', 'to', 'coverage', 'suspect']

export default function LinksPanel({
  embedded = false,
  t,
  links,
  byId,
  labels,
  activeId,
  canEdit,
  onPick,
  onDelete,
  onClose,
  headingId,
}) {
  const [sort, setSort] = useState({ key: 'from', dir: 'asc' })
  const rows = useMemo(() => {
    const name = (id) => {
      const d = byId.get(id)
      return docName(d)
    }
    return sortLinkRows(
      links.map((l) => ({
        link: l,
        from: name(l.fromDocumentId),
        to: name(l.toDocumentId),
        kind: relationLabel(t, l),
        coverage: l.coverage && Number.isFinite(l.coverage.percent) ? l.coverage.percent : null,
        suspect: Number(l.suspect) || 0,
        rules: Array.isArray(l.missingRules) && l.missingRules.length > 0,
      })),
      sort.key,
      sort.dir,
    )
  }, [links, byId, t, sort])
  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))
  const colLabel = {
    from: t('dmap.panel.from'),
    kind: t('dmap.panel.kind'),
    to: t('dmap.panel.to'),
    coverage: t('dmap.panel.coverage'),
    suspect: t('dmap.panel.warn'),
  }
  const pct = (n) => t('dmap.edge.pct', { n })
  return (
    <section
      aria-labelledby={headingId}
      data-testid="dm-link-list"
      data-dm-overlay=""
      onPointerDown={(e) => e.stopPropagation()}
      className={
        'dm-sheet absolute bottom-3 right-3 z-20 flex w-[min(560px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e3 ' +
        (embedded ? 'top-3' : 'top-16')
      }
    >
      <div className="flex items-center gap-2 border-b border-ui-line px-3 py-2">
        <h3 id={headingId} className="min-w-0 flex-1 text-sm font-semibold text-ui-text">
          {t('dmap.links.title', { n: links.length })}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('dmap.panel.close')}
          data-testid="dm-link-list-close"
          className="ui-focus inline-flex h-7 w-7 items-center justify-center rounded-md text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
        >
          <IconClose size={14} />
        </button>
      </div>
      <p className="px-3 pt-1.5 text-xs text-ui-text-3">
        {links.length ? t('dmap.links.hint') : t('dmap.links.empty')}
      </p>
      <div className="min-h-0 flex-1 overflow-auto px-1 pb-2">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-ui-surface text-ui-text-3">
            <tr>
              {COLS.map((c) => (
                <th
                  key={c}
                  scope="col"
                  aria-sort={
                    sort.key === c ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                  }
                  className="px-1.5 py-1 font-semibold"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(c)}
                    data-testid={`dm-link-sort-${c}`}
                    className="ui-focus rounded px-0.5 hover:text-ui-text"
                  >
                    {colLabel[c]}
                    {sort.key === c && (
                      <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>
                    )}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const l = r.link
              return (
                <tr
                  key={l.id}
                  data-active={activeId === l.id ? 'true' : undefined}
                  className={`border-t border-ui-line ${activeId === l.id ? 'bg-ui-accent-soft' : ''}`}
                >
                  <td className="px-1.5 py-1" colSpan={1}>
                    <button
                      type="button"
                      data-testid={`dm-link-item-${l.id}`}
                      onClick={() => onPick(l)}
                      onKeyDown={(e) => {
                        if (
                          (e.key === 'Delete' || e.key === 'Backspace') &&
                          canEdit &&
                          !isPendingLink(l)
                        ) {
                          e.preventDefault()
                          onDelete(l)
                        }
                      }}
                      className="ui-focus [overflow-wrap:anywhere] rounded text-left font-semibold text-ui-accent-soft-fg hover:underline"
                    >
                      {r.from}
                      <span className="sr-only">{` ${labels.get(l.id) || ''}`}</span>
                    </button>
                  </td>
                  <td className={`px-1.5 py-1 dm-edge-kind-${l.kind}`}>
                    <span className="text-ui-text-2 [overflow-wrap:anywhere]">{r.kind} →</span>
                  </td>
                  <td className="[overflow-wrap:anywhere] px-1.5 py-1 text-ui-text">{r.to}</td>
                  <td className="px-1.5 py-1 tabular-nums text-ui-text-2">
                    {r.coverage == null ? '—' : pct(r.coverage)}
                  </td>
                  <td className="px-1.5 py-1">
                    {r.suspect > 0 && (
                      <span className="block font-medium text-ui-warn">
                        {t('dmap.panel.suspect', { n: r.suspect })}
                      </span>
                    )}
                    {r.rules && <span className="block text-ui-warn">{t('dmap.panel.rules')}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
