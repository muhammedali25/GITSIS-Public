import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import useDataModel from '../../../hooks/useDataModel.js'
import { verificationActivityText } from '../../../i18n/verificationActivityKeys.js'
import { downloadDocument } from '../../../services/dataService.js'
import { listRequirementVerificationActivities } from '../../../services/verificationActivityService.js'
import { saveBlob } from '../../../utils/download.js'
import { Badge, Button } from '../../ui/index.js'
import ActivityResultForm from './ActivityResultForm.jsx'
import { formatDateTime } from '../../../utils/format.js'

const TONES = { Passed: 'ok', Failed: 'err', Blocked: 'warn' }

export default function VerificationActivityPanel({
  projectId,
  requirement,
  onRecorded,
  historical = false,
}) {
  const scope = useReadAccessScope(projectId)
  const { projectId: modelProjectId, version } = useDataModel()
  const modelVersion = modelProjectId === projectId ? version : null
  if (!scope.enabled || !requirement?.id || historical) return null
  return (
    <ActivityList
      key={JSON.stringify([
        scope.key,
        modelVersion,
        requirement.id,
        requirement.type,
        requirement.clearanceLevel,
      ])}
      projectId={projectId}
      requirement={requirement}
      onRecorded={onRecorded}
    />
  )
}

function ActivityList({ projectId, requirement, onRecorded }) {
  const { lang } = useLang()
  const { currentUser } = useAuth()
  const expectedActorId = currentUser.id
  const text = (key, variables) => verificationActivityText(lang, key, variables)
  const id = requirement.id
  const version = requirement.version
  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nextLoading, setNextLoading] = useState(false)
  const [downloadId, setDownloadId] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const nextRequest = useRef(null)
  const lifecycle = useRef(null)
  const openButton = useRef(null)
  const restoreFocus = useRef(false)

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifecycle.current = controller
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setLoading(true)
    setNextLoading(false)
    listRequirementVerificationActivities(
      projectId,
      id,
      { limit: 25 },
      {
        signal: controller.signal,
        expectedActorId,
      },
    )
      .then((result) => {
        if (!controller.signal.aborted) setPage(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPage(null)
          setError('loadError')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
      nextRequest.current?.abort()
      nextRequest.current = null
    }
  }, [projectId, id, version, refresh, expectedActorId])

  useLayoutEffect(() => {
    if (!loading && !formOpen && restoreFocus.current && openButton.current) {
      openButton.current.focus()
      restoreFocus.current = false
    }
  }, [formOpen, loading])

  const loadMore = async () => {
    if (!page?.nextCursor || nextRequest.current) return
    const controller = new AbortController()
    nextRequest.current = controller
    setNextLoading(true)
    setError('')
    try {
      const next = await listRequirementVerificationActivities(
        projectId,
        id,
        { limit: 25, cursor: page.nextCursor },
        { signal: controller.signal, expectedActorId },
      )
      if (controller.signal.aborted) return
      setPage((previous) => {
        const seen = new Set(previous.data.map((activity) => activity.id))
        return {
          ...next,
          data: [...previous.data, ...next.data.filter((activity) => !seen.has(activity.id))],
        }
      })
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (['NOT_FOUND', 'PERMISSION_DENIED', 'PROJECT_ACCESS_DENIED'].includes(failure?.code)) {
          setPage(null)
          setFormOpen(false)
        }
        setError('loadError')
      }
    } finally {
      if (!controller.signal.aborted) {
        nextRequest.current = null
        setNextLoading(false)
      }
    }
  }

  const download = async (evidence) => {
    const { signal } = lifecycle.current
    setDownloadId(evidence.id)
    setError('')
    try {
      const blob = await downloadDocument(projectId, evidence.id, { signal, expectedActorId })
      if (!signal.aborted) saveBlob(blob, evidence.fileName)
    } catch {
      if (!signal.aborted) setError('downloadError')
    } finally {
      if (!signal.aborted) setDownloadId(null)
    }
  }

  const closeForm = () => {
    restoreFocus.current = true
    setFormOpen(false)
  }

  const saved = (activity) => {
    if (lifecycle.current.signal.aborted) return
    closeForm()
    setLoading(true)
    setRefresh((n) => n + 1)
    onRecorded?.(activity)
  }

  return (
    <section className="space-y-3" aria-label={text('title')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{text('title')}</h2>
        {!formOpen && !loading && page?.canRecord && (
          <Button ref={openButton} size="sm" onClick={() => setFormOpen(true)}>
            {text('record')}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-ui-err">
          {text(error)}
        </p>
      )}
      {formOpen && page?.canRecord && (
        <ActivityResultForm
          projectId={projectId}
          requirement={requirement}
          expectedActorId={expectedActorId}
          onCancel={closeForm}
          onSaved={saved}
        />
      )}
      {loading ? (
        <p role="status">{text('loading')}</p>
      ) : page?.data.length ? (
        <ul className="divide-y divide-ui-line rounded border border-ui-line">
          {page.data.map((activity) => (
            <li
              key={activity.id}
              className="min-w-0 space-y-2 p-3 text-sm [overflow-wrap:anywhere]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong>{lang === 'en' ? activity.typeNameEn : activity.typeNameTr}</strong>
                <span className="text-ui-text-3">{text(`family.${activity.family}`)}</span>
                <Badge tone={TONES[activity.result]}>{text(activity.result)}</Badge>
                {!activity.current && <Badge tone="warn">{text('stale')}</Badge>}
              </div>
              <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-ui-text-3">
                <span>{activity.actorName}</span>
                <time dateTime={activity.recordedAt} aria-label={text('recordedAt')}>
                  {formatDateTime(activity.recordedAt)}
                </time>
                <span>{text('version', { version: activity.requirementVersion })}</span>
              </div>
              {activity.notes && <p className="whitespace-pre-wrap">{activity.notes}</p>}
              <button
                type="button"
                disabled={downloadId != null}
                onClick={() => download(activity.evidence)}
                className="ui-focus text-left font-medium text-ui-accent underline disabled:opacity-50"
              >
                {activity.evidence.fileName}
              </button>
            </li>
          ))}
        </ul>
      ) : page && !error ? (
        <p className="text-sm text-ui-text-3">{text('noResults')}</p>
      ) : null}
      {!loading && page?.nextCursor && (
        <Button size="sm" loading={nextLoading} onClick={loadMore}>
          {text('more')}
        </Button>
      )}
    </section>
  )
}
