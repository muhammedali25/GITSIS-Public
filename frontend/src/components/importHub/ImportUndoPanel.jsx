import { formatDateTime } from '../../utils/format.js'
import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useRefreshAfterImport from '../../hooks/useRefreshAfterImport.js'
import {
  applyImportUndo,
  listImportUndo,
  previewImportUndo,
} from '../../services/importUndoService.js'

const button = 'btn-secondary text-sm disabled:opacity-50'
const countKeys = ['documents', 'nodes', 'requirements', 'tests', 'updates', 'links']

function Summary({ batch }) {
  const { t } = useLang()
  return (
    <div className="space-y-1 text-sm">
      <p className="font-semibold">
        {t(`importUndo.${batch.kind}`)} · {formatDateTime(batch.createdAt)} · {batch.id.slice(0, 8)}
      </p>
      <p className="text-ui-text-2">
        {countKeys
          .filter((k) => batch.counts[k] > 0)
          .map((k) => t(`importUndo.${k}`, { n: batch.counts[k] }))
          .join(' · ')}
      </p>
    </div>
  )
}

function errorKey(err, applying) {
  if (err?.data?.block) return `importUndo.block.${err.data.block}`
  if (err?.code === 'IMPORT_UNDO_STALE') return 'importUndo.stale'
  if ([401, 403, 404].includes(err?.status)) return 'importUndo.denied'
  if (err?.status === 409 || err?.status === 423) return 'importUndo.block.protected'
  return applying ? 'importUndo.unknown' : 'importUndo.failed'
}

function Action({ projectId, undoId, onUndone, onBusy }) {
  const { t } = useLang()
  const refresh = useRefreshAfterImport(projectId)
  const [preview, setPreview] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const valid = (reason.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3
  const run = async (apply) => {
    if (pending.current || (apply && (!valid || !preview?.token || preview.block))) return
    pending.current = true
    setBusy(true)
    onBusy?.(true)
    setError('')
    let outcome
    try {
      if (apply) outcome = await applyImportUndo(projectId, preview, reason.trim())
      else setPreview(await previewImportUndo(projectId, undoId))
    } catch (err) {
      setPreview(null)
      if (err.code === 'IMPORT_UNDO_DONE') outcome = { id: undoId }
      else setError(errorKey(err, apply))
    } finally {
      pending.current = false
      setBusy(false)
      if (mounted.current) onBusy?.(false)
    }
    if (outcome && mounted.current) {
      setDone(true)
      refresh()
      onUndone?.(outcome)
    }
  }

  if (done)
    return (
      <p role="status" className="text-ui-ok">
        {t('importUndo.done')}
      </p>
    )
  if (!preview)
    return (
      <div className="space-y-2">
        <button type="button" className={button} disabled={busy} onClick={() => run(false)}>
          {t(busy ? 'importUndo.loading' : 'importUndo.open')}
        </button>
        {error && (
          <p role="alert" className="text-ui-err">
            {t(error)}
          </p>
        )}
      </div>
    )
  const { counts, block } = preview
  return (
    <section
      aria-label={t('importUndo.summary')}
      className="space-y-3 rounded border border-ui-border bg-ui-surface p-3 text-sm text-ui-text"
    >
      <Summary batch={preview} />
      {block ? (
        <p role="alert" className="text-ui-err">
          {t(`importUndo.block.${block}`)}
        </p>
      ) : (
        <>
          {preview.documentCode && <strong>{preview.documentCode}</strong>}
          {preview.codes?.length > 0 && (
            <p className="break-words">
              {t('importUndo.codes')} · {preview.codes.join(', ')}
            </p>
          )}
          <ul className="list-disc space-y-1 ps-5">
            {counts.nodes > 0 && (
              <li>{t(counts.documents ? 'importUndo.removeDoc' : 'importUndo.removeNodes')}</li>
            )}
            {(counts.requirements > 0 || counts.tests > 0) && <li>{t('importUndo.trash')}</li>}
            {counts.links > 0 && <li>{t('importUndo.unlink')}</li>}
            {counts.updates > 0 && <li>{t('importUndo.restore')}</li>}
            <li>{t('importUndo.keep')}</li>
          </ul>
          <label className="block">
            {t('importUndo.reason')}
            <textarea
              className="mt-1 block w-full rounded border border-ui-border bg-ui-surface p-2"
              rows={2}
              maxLength={500}
              disabled={busy}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => {
            setReason('')
            setPreview(null)
          }}
        >
          {t('importUndo.cancel')}
        </button>
        {!block && (
          <button
            type="button"
            className="btn-primary disabled:opacity-50"
            disabled={busy || !valid || !preview.token}
            onClick={() => run(true)}
          >
            {t(busy ? 'importUndo.applying' : 'importUndo.confirm')}
          </button>
        )}
      </div>
    </section>
  )
}

export function ImportUndoAction(props) {
  return <Action key={`${props.projectId}:${props.undoId}`} {...props} />
}

function History({ projectId, onUndone }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [offset, setOffset] = useState(0)
  const [page, setPage] = useState(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    listImportUndo(projectId, offset, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setPage(result)
      },
      (err) => {
        if (!controller.signal.aborted) setPage({ error: errorKey(err, false) })
      },
    )
    return () => controller.abort()
  }, [projectId, open, offset])

  const changePage = (to) => {
    setPage(null)
    setOffset(to)
  }
  const finish = (batch) => {
    setPage((p) => ({
      ...p,
      data: p.data.map((row) => (row.id === batch.id ? { ...row, undoneAt: true } : row)),
    }))
    onUndone?.(batch)
  }

  return (
    <div className="min-w-0 space-y-2 text-ui-text">
      <button
        type="button"
        className={button}
        aria-expanded={open}
        aria-controls={id}
        disabled={busy}
        onClick={() => {
          changePage(0)
          setOpen(!open)
        }}
      >
        {t('importUndo.history')}
      </button>
      {open && (
        <section id={id} className="space-y-3 rounded border border-ui-border p-3 text-sm">
          <p className="text-ui-text-2">{t('importUndo.scope')}</p>
          {!page && <p role="status">{t('importUndo.loading')}</p>}
          {page?.error && <p role="alert">{t(page.error)}</p>}
          {page?.data?.length === 0 && <p>{t('importUndo.empty')}</p>}
          {page?.data?.map((batch) => (
            <fieldset
              key={batch.id}
              disabled={busy}
              className="min-w-0 space-y-2 border-t border-ui-border pt-3"
            >
              <Summary batch={batch} />
              {batch.undoneAt ? (
                <p role="status" className="text-ui-ok">
                  {t('importUndo.done')}
                </p>
              ) : (
                <ImportUndoAction
                  projectId={projectId}
                  undoId={batch.id}
                  onUndone={finish}
                  onBusy={setBusy}
                />
              )}
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            {offset > 0 && (
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => changePage(offset - 20)}
              >
                {t('importUndo.previous')}
              </button>
            )}
            {page?.next != null && (
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => changePage(page.next)}
              >
                {t('importUndo.next')}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

export default function ImportUndoPanel(props) {
  return props.projectId ? <History key={props.projectId} {...props} /> : null
}
