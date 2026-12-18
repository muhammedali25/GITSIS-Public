import { useLayoutEffect, useState } from 'react'
import { useAuthOptional } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { getIngestionCandidateImage } from '../../../services/chainService.js'
import { Button } from '../../ui/index.js'

const supportedTypes = new Set(['image/png', 'image/jpeg'])

export const isWordImagePlaceholder = (candidate) =>
  candidate?.classification === 'information' && /^\[Görsel (?:T\d+\.)?\d+\]$/.test(candidate.text)

function ImageViewer({
  projectId,
  proposalId,
  candidateId,
  count,
  initialIndex,
  version,
  getVersion,
  actorId,
  t,
}) {
  const [zoom, setZoom] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const [index, setIndex] = useState(null)
  const [result, setResult] = useState(null)

  useLayoutEffect(() => {
    if (index === null) return undefined
    const savedVersion = getVersion()
    if (savedVersion !== version) return undefined
    const controller = new AbortController()
    const current = () => !controller.signal.aborted && getVersion() === savedVersion
    let url

    getIngestionCandidateImage(projectId, proposalId, candidateId, index, savedVersion, {
      signal: controller.signal,
      expectedActorId: actorId,
    })
      .then((blob) => {
        if (!current()) return
        if (!blob?.size || !supportedTypes.has(blob.type)) {
          setResult({ error: true })
          return
        }
        url = URL.createObjectURL(blob)
        setResult({ url, ext: blob.type === 'image/jpeg' ? 'jpg' : 'png' })
      })
      .catch(() => {
        if (current()) setResult({ error: true })
      })

    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [projectId, proposalId, candidateId, index, version, getVersion, actorId, attempt])

  const show = (next) => {
    setResult(null)
    setZoom(1)
    setIndex(next)
  }

  if (index === null) {
    return (
      <Button size="sm" onClick={() => show(initialIndex ?? 0)}>
        {t('chain.ing.preview.images.open')}
      </Button>
    )
  }
  const position = t('chain.ing.preview.images.position', { n: index + 1, total: count })
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {count > 1 && initialIndex == null && (
          <>
            <Button size="sm" disabled={index === 0} onClick={() => show(index - 1)}>
              {t('chain.ing.preview.images.previous')}
            </Button>
            <Button size="sm" disabled={index === count - 1} onClick={() => show(index + 1)}>
              {t('chain.ing.preview.images.next')}
            </Button>
          </>
        )}
        <span aria-live="polite">{position}</span>
        <Button size="sm" onClick={() => show(null)}>
          {t('common.close')}
        </Button>
      </div>
      {result?.url ? (
        <>
          <label className="flex items-center gap-1">
            {t('importUx.zoom')}
            <input
              className="min-w-0 flex-1"
              type="range"
              min={1}
              max={4}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
            />
            {zoom}×
          </label>
          <a
            download={`GITSIS-${index + 1}.${result.ext}`}
            href={result.url}
            className="text-ui-accent underline"
          >
            {t('transfer.downloadPicture')}
          </a>
          <div className="max-h-[45vh] overflow-auto">
            <img
              key={result.url}
              className="mx-auto max-w-none"
              style={{ width: zoom * 100 + '%' }}
              src={result.url}
              alt={position}
              onError={() => setResult({ error: true })}
            />
          </div>
        </>
      ) : result?.error ? (
        <div role="alert" className="text-ui-err">
          {t('chain.ing.preview.images.unavailable')}
          <Button
            size="sm"
            onClick={() => {
              setResult(null)
              setAttempt((n) => n + 1)
            }}
          >
            {t('app.retry')}
          </Button>
        </div>
      ) : (
        <p role="status">{t('chain.ing.preview.images.loading')}</p>
      )}
    </>
  )
}

function SavedImageViewer({ saved, ...props }) {
  const access = useReadAccessScope(props.projectId)
  if (!saved || !access.enabled || !Number.isSafeInteger(props.version)) {
    return (
      <Button size="sm" disabled>
        {props.t('chain.ing.preview.images.open')}
      </Button>
    )
  }
  const key = JSON.stringify([
    access.key,
    props.proposalId,
    props.candidateId,
    props.version,
    props.count,
  ])
  return <ImageViewer key={key} {...props} />
}

export default function SourceCandidateImages({
  projectId,
  proposalId,
  candidate,
  version,
  getVersion,
  saved,
  initialIndex,
}) {
  const { t } = useLang()
  const auth = useAuthOptional()
  const count = candidate?.rich?.images ?? 0
  const ready = candidate?.rich?.state === 'ready' && count > 0
  if (!count && !isWordImagePlaceholder(candidate)) return null
  return (
    <div
      data-testid="source-candidate-images"
      className="space-y-1.5 border-b border-ui-line bg-ui-surface p-3 text-xs text-ui-text-2"
    >
      <p>
        {t(ready ? 'chain.ing.preview.images.ready' : 'chain.ing.preview.images.unsupported', {
          n: count,
        })}
      </p>
      {ready && auth && (
        <SavedImageViewer
          projectId={projectId}
          proposalId={proposalId}
          candidateId={candidate.id}
          count={count}
          initialIndex={initialIndex}
          version={version}
          getVersion={getVersion}
          saved={saved && auth.can('read') && auth.can('ingest_document')}
          actorId={auth.currentUser?.id}
          t={t}
        />
      )}
    </div>
  )
}
