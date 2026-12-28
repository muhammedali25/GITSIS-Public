// ============================================================================
//  LinksPanel.jsx — Bağlantı listesi (madde 50): araç kümesindeki düğmeyle açılan yan panel. Her
//  bağlantı iki kısa satırdır: kodlar ve kapsam, altında ilişki ve uyarı. Tam adlar ipucunda ve
//  erişilebilir addadır. Satıra tıklamak / Enter bağı seçer, haritada ortalar ve ayrıntısını açar;
//  Delete silmeyi sorar. Altta dokümanların ortak ürünleri yazar (panel açılınca yüklenir).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useMemo, useState } from 'react'
import HeadingHelp from '../common/HeadingHelp.jsx'
import { IconSort } from '../common/glyphs.jsx'
import { IconArrowDown, IconArrowUp, IconClose } from '../common/Icons.jsx'
import { IconButton, Menu, Select } from '../ui/index.js'
import { isPendingLink } from './mapMath.js'
import { codeOf } from './mapText.js'
import { docName, relationDirection, relationLabel } from '../../utils/documentRelations.js'
import { sortLinkRows } from './mapTools.js'
import { useOverview } from '../overview/useOverview.js'

const SORTS = [
  ['from', 'dmap.panel.from'],
  ['kind', 'dmap.panel.kind'],
  ['to', 'dmap.panel.to'],
  ['coverage', 'dmap.panel.coverage'],
  ['suspect', 'dmap.panel.warn'],
]

/** En az iki dokümanın bağlı olduğu ürünler; doküman seçiliyse yalnız onun ürünleri. */
function SharedProducts({ projectId, documentId, byId, t }) {
  const { data, error } = useOverview(projectId)
  if (error)
    return (
      <p role="status" className="px-2 py-2 text-xs text-ui-text-2">
        {t('dmap.links.productsError')}
      </p>
    )
  const shared = (data?.products || [])
    .map((product) => ({
      ...product,
      documents: [...new Set(product.documentIds)].map((id) => byId.get(id)).filter(Boolean),
    }))
    .filter(
      ({ documents }) =>
        documents.length > 1 && (!documentId || documents.some((d) => d.id === documentId)),
    )
  if (!shared.length) return null
  return (
    <section
      data-testid="dm-shared-products"
      className="mx-2 mt-2 border-t border-ui-line pt-3 text-[13px] leading-5"
    >
      <h4 className="text-xs font-medium text-ui-text-2">{t('dmap.links.products')}</h4>
      <dl>
        {shared.map(({ id, name, documents }) => (
          <div key={id} className="py-1.5">
            <dt className="font-medium text-ui-text">{name}</dt>
            <dd className="text-xs text-ui-text-2" title={documents.map(docName).join('\n')}>
              {documents.map(codeOf).join(' · ')}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export default function LinksPanel({
  projectId,
  t,
  lang,
  documentId,
  onDocumentChange,
  links,
  byId,
  labels,
  activeId,
  canEdit,
  onPick,
  onDelete,
  onClose,
  headingId,
  style,
}) {
  const [sort, setSort] = useState({ key: 'from', dir: 'asc' })
  const en = lang === 'en'
  const documents = useMemo(
    () =>
      [...byId.values()].sort((a, b) =>
        docName(a).localeCompare(docName(b), lang, { numeric: true }),
      ),
    [byId, lang],
  )
  const rows = useMemo(() => {
    const matches = links.filter(
      (l) =>
        byId.has(l.fromDocumentId) &&
        byId.has(l.toDocumentId) &&
        (!documentId || l.fromDocumentId === documentId || l.toDocumentId === documentId),
    )
    return sortLinkRows(
      matches.map((l) => {
        const [from, to] = [byId.get(l.fromDocumentId), byId.get(l.toDocumentId)]
        // Doküman seçiliyken ilişkinin yönü de yazar ("Giden atıf", "İçerir · Gelen").
        const way = documentId && relationDirection(l.kind, l.fromDocumentId === documentId, lang)
        const kind = relationLabel(t, l)
        return {
          link: l,
          from: docName(from),
          to: docName(to),
          codes: [codeOf(from), codeOf(to)],
          kind,
          relation: l.kind === 'references' && way ? way : [kind, way].filter(Boolean).join(' · '),
          coverage: l.coverage && Number.isFinite(l.coverage.percent) ? l.coverage.percent : null,
          suspect: Number(l.suspect) || 0,
          rules: Array.isArray(l.missingRules) && l.missingRules.length > 0,
        }
      }),
      sort.key,
      sort.dir,
    )
  }, [links, byId, t, lang, sort, documentId])
  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))
  const SortMark = sort.dir === 'asc' ? IconArrowUp : IconArrowDown
  return (
    <section
      aria-labelledby={headingId}
      data-testid="dm-link-list"
      data-dm-overlay=""
      onPointerDown={(e) => e.stopPropagation()}
      style={style}
      className="dm-sheet absolute z-20 flex w-80 flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface text-ui-text shadow-e3"
    >
      <div className="flex shrink-0 items-start gap-1 py-2 pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <HeadingHelp title={t('dmap.panel.title')} help={rows.length ? t('dmap.links.hint') : ''}>
            <h3 id={headingId} className="truncate text-sm font-semibold leading-7">
              {t('dmap.panel.title')}
            </h3>
            <span className="ml-1 text-[13px] tabular-nums text-ui-text-2">{rows.length}</span>
          </HeadingHelp>
        </div>
        {rows.length > 1 && (
          <Menu
            label={t('dmap.links.sort')}
            trigger={<IconSort size={16} />}
            buttonProps={{ 'data-testid': 'dm-link-sort' }}
            items={SORTS.map(([key, label]) => ({
              key: `sort-${key}`,
              label: t(label),
              icon: sort.key === key ? <SortMark size={15} /> : undefined,
              onSelect: () => toggleSort(key),
              testId: `dm-link-sort-${key}`,
            }))}
          />
        )}
        <IconButton
          size="sm"
          label={t('dmap.panel.close')}
          onClick={onClose}
          data-testid="dm-link-list-close"
        >
          <IconClose size={14} />
        </IconButton>
      </div>
      <div className="shrink-0 px-4 pb-2">
        <Select
          aria-label={en ? 'Document' : 'Doküman'}
          data-testid="dm-link-document"
          value={documentId || ''}
          onChange={(e) => onDocumentChange(e.target.value)}
        >
          <option value="">{en ? 'All documents' : 'Tüm dokümanlar'}</option>
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {docName(doc)}
            </option>
          ))}
        </Select>
      </div>
      <p role="status" className={rows.length ? 'sr-only' : 'px-4 pb-4 text-[13px] text-ui-text-2'}>
        {!rows.length && t(documentId ? 'dmap.status.noLinks' : 'dmap.links.empty')}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ul>
          {rows.map((r) => {
            const l = r.link
            const warnings = [
              r.suspect > 0 && t('dmap.panel.suspect', { n: r.suspect }),
              r.rules && t('dmap.panel.rules'),
            ].filter(Boolean)
            return (
              <li key={l.id} data-active={activeId === l.id ? 'true' : undefined}>
                <button
                  type="button"
                  data-testid={`dm-link-item-${l.id}`}
                  title={`${r.from} → ${r.to}`}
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
                  className={`ui-focus grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded-md px-2 py-1.5 text-left leading-5 ${
                    activeId === l.id ? 'bg-ui-accent-soft' : 'hover:bg-ui-surface-3'
                  }`}
                >
                  <span aria-hidden="true" className="truncate text-[13px] font-medium">
                    {r.codes[0]} <Mark>→</Mark> {r.codes[1]}
                  </span>
                  <span aria-hidden="true" className="text-[13px] tabular-nums text-ui-text-2">
                    {r.coverage != null && t('dmap.edge.pct', { n: r.coverage })}
                  </span>
                  <span
                    aria-hidden={documentId ? undefined : 'true'}
                    className="col-span-2 truncate text-xs leading-4 text-ui-text-2"
                  >
                    {r.relation}
                    {warnings.map((text) => (
                      <span key={text}>
                        {' · '}
                        <span className="text-ui-warn">{text}</span>
                      </span>
                    ))}
                  </span>
                  <span className="sr-only">{labels.get(l.id) || `${r.from} → ${r.to}`}</span>
                </button>
              </li>
            )
          })}
        </ul>
        {projectId && (
          <SharedProducts projectId={projectId} documentId={documentId} byId={byId} t={t} />
        )}
      </div>
    </section>
  )
}
