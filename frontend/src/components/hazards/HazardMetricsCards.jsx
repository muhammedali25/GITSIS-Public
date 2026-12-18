import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useHazardModule from '../../hooks/useHazardModule.js'
import useDataModel from '../../hooks/useDataModel.js'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { HAZARD_STATUSES, getHazardMetrics } from '../../services/hazardService.js'

function HazardCounts({ projectId, actorId }) {
  const { t, lang } = useLang()
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    getHazardMetrics(projectId, { signal: controller.signal, expectedActorId: actorId }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ data })
      },
      () => {
        if (!controller.signal.aborted) setResult({ failed: true })
      },
    )
    return () => controller.abort()
  }, [projectId, actorId])

  const data = result?.data
  const format = new Intl.NumberFormat(lang)
  return (
    <section
      className="card space-y-2 p-3"
      aria-label={t('hz.metrics.title')}
      data-testid="hazard-metrics"
    >
      <h2 className="text-sm font-bold text-ui-text">{t('hz.metrics.title')}</h2>
      {!result && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {result?.failed && (
        <p role="alert" className="text-sm text-ui-err">
          {t('hz.metrics.failed')}
        </p>
      )}
      {data && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {[
            [t('hz.metrics.total'), data.total],
            [t('hz.metrics.assessed'), data.residualAssessed],
            ...HAZARD_STATUSES.map((status) => [t(`hz.status.${status}`), data.byStatus[status]]),
          ].map(([label, count]) => (
            <div key={label} className="rounded-md border border-ui-line p-2">
              <dt className="text-xs text-ui-text-2">{label}</dt>
              <dd className="text-base font-bold tabular-nums text-ui-text">
                {format.format(count)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

export default function HazardMetricsCards({ projectId }) {
  const { currentUser, can, isProjectLead } = useAuth()
  const module = useHazardModule()
  const scope = useReadAccessScope(projectId)
  const { model } = useDataModel()
  const canRead =
    isProjectLead ||
    model.itemTypes.some(
      (type) => type.kind === 'requirement' && can('read', type.permissionComponent),
    )
  if (!scope.enabled || !module.enabled || module.projectId !== projectId || !canRead) return null
  return <HazardCounts key={scope.key} projectId={projectId} actorId={currentUser.id} />
}
