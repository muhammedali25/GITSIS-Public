import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { downloadDocument, listDocuments } from '../../services/dataService.js'
import {
  attachHazardEvidence,
  invalidateHazardEvidence,
  listHazardEvidence,
} from '../../services/hazardService.js'
import { saveBlob } from '../../utils/download.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { Button, Select } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { hazardErrorText } from './hazardErrors.js'

export default function HazardEvidenceTab({ projectId, hazard, editable, actionScope }) {
  const { t } = useLang()
  const [page, setPage] = useState(null)
  const [documents, setDocuments] = useState(null)
  const [selected, setSelected] = useState('')
  const [invalidating, setInvalidating] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(
    async (cursor) => {
      const scope = actionScope()
      try {
        const next = await listHazardEvidence(projectId, hazard.id, cursor, scope)
        if (scope.signal.aborted) return
        setPage((prior) => ({
          data: [...(cursor ? prior.data : []), ...next.data],
          nextCursor: next.nextCursor,
        }))
      } catch (err) {
        if (!scope.signal.aborted) setError(err)
      }
    },
    [actionScope, projectId, hazard.id],
  )
  useEffect(() => {
    void load()
  }, [load])

  async function operation(effect) {
    const scope = actionScope()
    setBusy(true)
    setError(null)
    try {
      await effect(scope)
    } catch (err) {
      if (!scope.signal.aborted) setError(err)
    } finally {
      if (!scope.signal.aborted) setBusy(false)
    }
  }

  const openLibrary = () =>
    operation(async (scope) => {
      const list = await listDocuments(projectId, scope)
      if (!scope.signal.aborted)
        setDocuments(
          (Array.isArray(list) ? list : list.data || []).filter(
            (file) => (file.clearanceLevel ?? 1) <= hazard.clearanceLevel,
          ),
        )
    })
  const attach = () =>
    operation(async (scope) => {
      await attachHazardEvidence(projectId, hazard.id, selected, scope)
      if (scope.signal.aborted) return
      setDocuments(null)
      setSelected('')
      await load()
    })
  const download = (file) =>
    operation(async (scope) => {
      const blob = await downloadDocument(projectId, file.id, scope)
      if (!scope.signal.aborted) saveBlob(blob, libraryFile(file, t).fileName)
    })
  const attached = new Set(
    page?.data.filter((row) => !row.invalidatedAt).map((row) => row.document.id),
  )

  return (
    <section className="space-y-3" aria-label={t('hz.tab.evidence')} data-testid="hazard-evidence">
      {editable && documents === null && (
        <Button size="sm" variant="primary" disabled={busy} onClick={openLibrary}>
          {t('hz.evidence.choose')}
        </Button>
      )}
      {documents && (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label={t('hz.evidence.file')}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">{t('hz.evidence.file')}</option>
            {documents
              .filter((file) => !attached.has(file.id))
              .map((file) => (
                <option key={file.id} value={file.id}>
                  {libraryFile(file, t).fileName}
                </option>
              ))}
          </Select>
          <Button size="sm" variant="primary" disabled={busy || !selected} onClick={attach}>
            {t('hz.evidence.attach')}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              setDocuments(null)
              setSelected('')
            }}
          >
            {t('form.cancel')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-ui-err">
          {hazardErrorText(error, t, t('hz.evidence.failed'))}
        </p>
      )}
      {!page && !error && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {page?.data.length === 0 && (
        <p className="text-sm text-ui-text-2">{t('hz.evidence.empty')}</p>
      )}
      {Boolean(page?.data.length) && (
        <ul className="divide-y divide-ui-line rounded-md border border-ui-line">
          {page.data.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1 break-words text-ui-text">
                <span>{libraryFile(row.document, t).fileName}</span>
                {row.invalidatedAt && (
                  <p className="text-xs text-ui-text-3">
                    {t('hz.evidence.invalid')}
                    {row.invalidReason ? ` · ${row.invalidReason}` : ''}
                  </p>
                )}
              </div>
              {!row.invalidatedAt && (
                <Button size="sm" disabled={busy} onClick={() => download(row.document)}>
                  {t('hz.evidence.download')}
                </Button>
              )}
              {editable && !row.invalidatedAt && (
                <Button size="sm" disabled={busy} onClick={() => setInvalidating(row)}>
                  {t('hz.evidence.invalidate')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {page?.nextCursor && (
        <Button size="sm" disabled={busy} onClick={() => operation(() => load(page.nextCursor))}>
          {t('hz.evidence.more')}
        </Button>
      )}
      {invalidating && (
        <ReasonModal
          open
          onClose={() => setInvalidating(null)}
          title={t('hz.evidence.invalidate')}
          itemLabel={libraryFile(invalidating.document, t).fileName}
          hint={t('reason.hint')}
          confirmLabel={t('hz.evidence.invalidate')}
          onConfirm={async (reason) => {
            const scope = actionScope()
            await invalidateHazardEvidence(projectId, hazard.id, invalidating.id, reason, scope)
            if (scope.signal.aborted) return
            setInvalidating(null)
            await load()
          }}
        />
      )}
    </section>
  )
}
