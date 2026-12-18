// ============================================================================
//  useTableQuery — bir liste sayfasının sorgu satırı bağlaması (Adım 12, A2). Sorgu metni, çipli sayfalarda
//  `filters.query`'de yaşar (çiplerle birlikte oturumda, `?query=` ile URL'de, kayıtlı görünümde saklanır); çipsiz tablolarda
//  (kusur, belge) `useQueryText` verir. Doluyken tablo `useQueryTable` ile sunucudan beslenir. Boşken `qb.active` false:
//  sayfa bugünkü istemci süzgecini AYNEN kullanır.
//  Döner: { qb, tableRef, barProps, chipsGuardProps } — sayfa `<QueryBar {...barProps} />` çizer, tabloyu `tableRef` taşıyan bir
//  kaba sarar, çip alanının kabına `{...chipsGuardProps}` yayar.
// ============================================================================
import { useMemo, useRef } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import useQueryTable from './useQueryTable.js'
import useTermHighlight from './useTermHighlight.js'
import { filtersToQuery, serverSortOf } from '../utils/queryLang.js'
import { UNASSIGNED, countActive } from './useEntityFilters.js'

/**
 * @param {object} o
 * @param {object} [o.fx]        useEntityFilters() — verilirse metin ve çip dönüşümü oradan
 * @param {string} [o.text]      fx yoksa sorgu metni
 * @param {Function} [o.setText] fx yoksa metni değiştirir
 */
export default function useTableQuery({
  entity,
  navKey,
  fx = null,
  text = '',
  setText = null,
  rowLayout = null,
  scope = '',
  rev = '',
  enabled = true,
  limit,
}) {
  const { projectId } = useApp()
  const { t } = useLang()
  const query = fx ? fx.filters.query || '' : text || ''
  const sort = useMemo(() => serverSortOf(rowLayout), [rowLayout])
  const qb = useQueryTable({
    projectId,
    entity,
    text: query,
    sort,
    scope,
    rev,
    enabled,
    ...(limit ? { limit } : {}),
  })
  const tableRef = useRef(null)
  useTermHighlight(() => tableRef.current, qb.terms)
  const barProps = {
    projectId,
    entity,
    navKey,
    value: query,
    onCommit: (q) => (fx ? fx.set('query', q) : setText?.(q)),
    qb,
    chips: fx
      ? {
          activeCount: countActive(fx.filters),
          convert: () => filtersToQuery(fx.filters, { entity, unassigned: UNASSIGNED }),
          onClear: fx.clearChips,
        }
      : null,
  }
  // Sorgu etkinken çip alanının üzerine yayılır (paylaşılan sayfa JSX'ini sarmalamadan): pasif + görünür ipucu.
  const chipsGuardProps = qb.active
    ? {
        'aria-disabled': 'true',
        inert: '',
        'data-testid': 'chips-disabled',
        title: t('qry.chips.disabled'),
        style: { opacity: 0.5, pointerEvents: 'none' },
      }
    : {}
  return { qb, tableRef, barProps, chipsGuardProps }
}
