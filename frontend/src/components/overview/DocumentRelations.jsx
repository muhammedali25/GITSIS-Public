import { lazy, Suspense, useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useOverview } from './useOverview.js'

const OverviewRelations = lazy(() => import('./OverviewRelations.jsx'))

export default function DocumentRelations({
  projectId,
  onNavigate,
  queryFilter,
  queryPending,
  onClearQuery,
}) {
  const { t } = useLang()
  const { data, error, loading, refresh } = useOverview(projectId)
  const visible = useMemo(() => {
    if (!data || data.project?.id !== projectId || data.scope !== 'project') return null
    if (!queryFilter) return data
    // OverviewRelations yalnızca iki ucu da bu listede olan bağları ve ortak ürünleri işler.
    return { ...data, documents: data.documents.filter((doc) => queryFilter.ids.has(doc.id)) }
  }, [data, projectId, queryFilter])

  const pending = <p role="status">{t('app.loading')}</p>
  if (loading) return pending
  if (error)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-ui-err">
        {t('overviewLite.networkError')}
        <button type="button" className="btn-secondary" onClick={refresh}>
          {t('app.retry')}
        </button>
      </div>
    )
  if (!visible) return null
  return (
    <section className="card min-w-0 p-4" aria-label={t('overviewLite.network')}>
      {(queryFilter || queryPending) && (
        <p className="mb-3 text-sm text-ui-text-2">
          {t(queryPending ? 'overviewLite.queryPending' : 'overviewLite.filtered')}{' '}
          <button type="button" className="ui-focus underline" onClick={onClearQuery}>
            {t('overviewLite.clear')}
          </button>
        </p>
      )}
      {!queryPending && (
        <Suspense fallback={pending}>
          <OverviewRelations data={visible} onNavigate={onNavigate} />
        </Suspense>
      )}
    </section>
  )
}
