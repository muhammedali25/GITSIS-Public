import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { listHazardTrash, restoreHazard } from '../../services/hazardService.js'
import { Button } from '../ui/index.js'
import { hazardErrorText } from './hazardErrors.js'
import { formatDate } from '../../utils/format.js'

const PAGE_SIZE = 25

function TrashList({ projectId, onRestored, actorId }) {
  const { t } = useLang()
  const [offset, setOffset] = useState(0)
  const [refresh, setRefresh] = useState(0)
  const [result, setResult] = useState(null)
  const [restoring, setRestoring] = useState(null)
  const [restored, setRestored] = useState(null)
  const [error, setError] = useState(null)
  const restoreRequest = useRef(null)
  const page = result?.offset === offset && result?.refresh === refresh ? result : null

  useEffect(() => {
    const controller = new AbortController()
    listHazardTrash(projectId, {
      offset,
      limit: PAGE_SIZE,
      signal: controller.signal,
      expectedActorId: actorId,
    }).then(
      (response) => {
        if (!controller.signal.aborted) setResult({ ...response, offset, refresh })
      },
      (err) => {
        if (!controller.signal.aborted) setResult({ error: err, offset, refresh })
      },
    )
    return () => controller.abort()
  }, [projectId, actorId, offset, refresh])

  useEffect(() => () => restoreRequest.current?.abort(), [])

  const restore = async (row) => {
    if (restoreRequest.current) return
    const controller = new AbortController()
    restoreRequest.current = controller
    setRestoring(row.id)
    setError(null)
    setRestored(null)
    try {
      await restoreHazard(projectId, row.id, {
        signal: controller.signal,
        expectedActorId: actorId,
      })
      if (controller.signal.aborted) return
      setRestored(row.code)
      if (page.data.length === 1 && offset > 0) setOffset(Math.max(0, offset - PAGE_SIZE))
      setRefresh((n) => n + 1)
      onRestored?.()
    } catch (err) {
      if (!controller.signal.aborted) setError(err)
    } finally {
      if (!controller.signal.aborted) {
        restoreRequest.current = null
        setRestoring(null)
      }
    }
  }

  return (
    <div className="space-y-3" data-testid="hazard-trash">
      {restored && (
        <p role="status" className="text-sm text-ui-ok">
          {t('hz.trash.opened', { code: restored })}
        </p>
      )}
      {(page?.error || error) && (
        <p role="alert" className="text-sm text-ui-err">
          {hazardErrorText(
            page?.error || error,
            t,
            t(page?.error ? 'hz.loadError' : 'form.saveError'),
          )}
        </p>
      )}
      {!page && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {page?.data?.length === 0 && <p className="text-sm text-ui-text-2">{t('hz.trash.empty')}</p>}
      {page?.data?.length > 0 && (
        <ul className="divide-y divide-ui-line rounded-md border border-ui-line">
          {page.data.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <span className="mr-2 font-mono text-xs font-semibold text-ui-accent-soft-fg">
                  {row.code}
                </span>
                <span className="break-words text-sm text-ui-text">{row.title}</span>
                <time className="block text-xs text-ui-text-3" dateTime={row.deletedAt}>
                  {formatDate(row.deletedAt)}
                </time>
              </div>
              <Button
                size="sm"
                aria-label={t('hz.trash.restoreNamed', { code: row.code })}
                onClick={() => restore(row)}
                disabled={Boolean(restoring)}
                aria-busy={restoring === row.id || undefined}
              >
                {t('hz.trash.restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {page?.data && (offset > 0 || page.total > PAGE_SIZE) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span aria-live="polite" className="text-xs text-ui-text-2">
            {t('hz.trash.range', {
              start: page.data.length ? offset + 1 : 0,
              end: offset + page.data.length,
              total: page.total,
            })}
          </span>
          <Button
            size="sm"
            disabled={offset === 0 || Boolean(restoring)}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            {t('hz.trash.previous')}
          </Button>
          <Button
            size="sm"
            disabled={offset + PAGE_SIZE >= page.total || Boolean(restoring)}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            {t('hz.trash.next')}
          </Button>
        </div>
      )}
    </div>
  )
}

export default function HazardTrash(props) {
  const { currentUser } = useAuth()
  const scope = useReadAccessScope(props.projectId)
  return scope.enabled ? <TrashList key={scope.key} {...props} actorId={currentUser.id} /> : null
}
