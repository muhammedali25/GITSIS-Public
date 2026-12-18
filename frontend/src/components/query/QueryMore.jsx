// ============================================================================
//  QueryMore.jsx — sorgu sonuçlarında "daha fazla" (sözleşme 19 §3.1 `nextCursor`): tablonun altındaki gözcü
//  (hooks/useLoadMoreSentinel.js) sona yaklaşınca sonraki sayfayı ister; düğme her zaman yedektir. Toplam ve gösterilen
//  satır sayısı yazıyla verilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import useLoadMoreSentinel from '../../hooks/useLoadMoreSentinel.js'

export default function QueryMore({ qb, shown }) {
  const { t } = useLang()
  const sentinel = useLoadMoreSentinel(qb.loadMore, qb.hasMore && !qb.loading && !qb.loadingMore)
  if (!qb.active || qb.status === 'idle') return null
  const left = Math.max(0, (qb.total || 0) - qb.rows.length)
  // `shown`: sayfa sonuçları istemcide ayrıca daralttıysa görünen satır sayısı (sunucu toplamından ayrı gösterilir).
  const narrowed = shown !== undefined
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 py-2 text-[13px] text-ui-text-3"
      data-testid="query-more"
    >
      <span role="status">
        {narrowed
          ? t('qry.shownNarrowed', { shown, loaded: qb.rows.length, total: qb.total })
          : t('qry.shown', { shown: qb.rows.length, total: qb.total })}
      </span>
      {qb.hasMore && (
        <>
          <div ref={sentinel} aria-hidden="true" className="h-px w-px" />
          <button
            type="button"
            data-testid="query-more-btn"
            disabled={qb.loadingMore}
            onClick={qb.loadMore}
            className="ui-focus inline-flex h-8 items-center rounded-md border border-ui-field bg-ui-surface px-3 font-semibold text-ui-text hover:bg-ui-surface-2 disabled:opacity-50"
          >
            {t('qry.more', { n: left })}
          </button>
        </>
      )}
    </div>
  )
}
