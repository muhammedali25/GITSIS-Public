import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import { rescanImages } from '../../../services/chainService.js'
import { Button } from '../../ui/index.js'

export default function ImageRescan(props) {
  const scope = useReadAccessScope(props.projectId)
  return scope.enabled ? (
    <Scan key={JSON.stringify([scope.key, props.fileId, props.documentId])} {...props} />
  ) : null
}

function Scan({ projectId, fileId, documentId }) {
  const { t } = useLang()
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(false)
  const active = useRef(null)
  useEffect(() => () => active.current?.abort(), [])
  const run = async () => {
    if (loading) return
    const request = new AbortController()
    active.current = request
    setLoading(true)
    setReport(null)
    try {
      const data = await rescanImages(
        projectId,
        { sourceDocumentId: fileId, previousDocumentId: documentId },
        { signal: request.signal },
      )
      if (!request.signal.aborted) setReport(data)
    } catch {
      if (!request.signal.aborted) setReport({ failed: true })
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }
  return (
    <div className="mt-2 space-y-1 text-xs text-ui-text-2">
      <Button size="sm" type="button" onClick={run} loading={loading} disabled={loading}>
        {t('transfer.scan')}
      </Button>
      {report?.failed ? (
        <p role="alert">{t('transfer.scanError')}</p>
      ) : (
        report && (
          <div role="status" className="rounded-lg bg-ui-surface-2 p-2">
            <p className="font-semibold">{t('transfer.scanCounts', report)}</p>
            <p>{t('transfer.scanNote')}</p>
            {!!report.unmatched?.length && (
              <details>
                <summary>{t('transfer.scanPlaces')}</summary>
                <ol className="max-h-48 overflow-y-auto">
                  {report.unmatched.map((at) => (
                    <li key={at.image}>
                      {['image', 'table', 'row', 'column', 'paragraph']
                        .filter((k) => at[k])
                        .map((k) => t('transfer.' + k) + ' ' + at[k])
                        .join(' · ')}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )
      )}
    </div>
  )
}
