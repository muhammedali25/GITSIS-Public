import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDocumentMap } from '../../services/documentMapService.js'
import { docName } from '../../utils/documentRelations.js'

// Count distinct neighbours, never link IDs or names from a cached list.
function visibleNeighbours(map, projectId, documentId) {
  if (!Array.isArray(map?.documents) || !Array.isArray(map.links)) return null
  const documents = new Map(
    map.documents
      .filter((d) => d.id && !d.deletedAt && (!d.projectId || d.projectId === projectId))
      .map((d) => [d.id, d]),
  )
  if (!documents.has(documentId)) return null
  const ids = new Set()
  for (const link of map.links) {
    if (link.deletedAt || (link.projectId && link.projectId !== projectId)) continue
    if (link.fromDocumentId === documentId) ids.add(link.toDocumentId)
    if (link.toDocumentId === documentId) ids.add(link.fromDocumentId)
  }
  documents.delete(documentId)
  return {
    rows: [...documents.values()].filter((d) => ids.has(d.id)),
    truncated: map.truncated,
  }
}

export default function DocumentDeleteImpact({ projectId, documentId }) {
  const { t } = useLang()
  const [result, setResult] = useState()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const map = await getDocumentMap(projectId)
        if (active) setResult(visibleNeighbours(map, projectId, documentId))
      } catch {
        if (active) setResult(null)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [projectId, documentId, attempt])

  return (
    <div className="mt-2" role="status" data-testid="document-delete-impact">
      {result === undefined ? (
        t('app.loading')
      ) : !result ? (
        <>
          {t('spec.s.linkedDocumentsCouldNotBeVerified')}{' '}
          <button
            type="button"
            className="ui-focus underline"
            onClick={() => {
              setResult(undefined)
              setAttempt((n) => n + 1)
            }}
          >
            {t('cell.fail.retry')}
          </button>
        </>
      ) : (
        <>
          <p className="font-semibold">
            {t('spec.s.visibleLinkedDocuments')} · {result.rows.length}
          </p>
          {result.rows.length > 0 && (
            <>
              <ul className="my-1 max-h-32 overflow-y-auto text-xs" tabIndex={0}>
                {result.rows.map((d) => (
                  <li className="break-words" key={d.id}>
                    {docName(d)}
                  </li>
                ))}
              </ul>
              {t('spec.s.theseDocumentsWillRemainTheirLinks')}
            </>
          )}
          {result.truncated && <p>{t('spec.s.theMapIsIncompleteMoreLinks')}</p>}
        </>
      )}
    </div>
  )
}
