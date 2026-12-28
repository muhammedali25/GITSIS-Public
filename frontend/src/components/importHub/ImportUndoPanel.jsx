import { formatDateTime } from '../../utils/format.js'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useInRouterContext } from 'react-router-dom'
import { specDocumentPath } from '../../utils/routes.js'
import { useLang } from '../../context/LanguageContext.jsx'
import useRefreshAfterImport from '../../hooks/useRefreshAfterImport.js'
import { IconHistory } from '../common/Icons.jsx'
import ListCard from '../common/ListCard.jsx'
import { Button, EmptyState, SkeletonRows } from '../ui/index.js'
import {
  applyImportUndo,
  listImportUndo,
  previewImportUndo,
} from '../../services/importUndoService.js'

const countKeys = ['documents', 'nodes', 'requirements', 'tests', 'updates', 'links']

/** Sıfır olmayan sayılar: "Yeni gereksinim: 3 · Güncellenen gereksinim: 1". */
export const countText = (counts, t) =>
  countKeys
    .filter((k) => counts?.[k] > 0)
    .map((k) => t(`importUndo.${k}`, { n: counts[k] }))
    .join(' · ')

// Kayıt kimliği gösterilmez: kişi aktarımı dosya ve doküman adından tanır.
function Summary({ batch }) {
  const { t } = useLang()
  const counts = countText(batch.counts, t)
  return (
    <div className="min-w-0 flex-1 basis-60 space-y-1 break-words text-[13px]">
      {batch.sourceName && <p className="font-semibold">{batch.sourceName}</p>}
      {batch.document && (
        <p>{[batch.document.code, batch.document.title].filter(Boolean).join(' — ')}</p>
      )}
      <p className="text-ui-text-2">
        {[t(`importUndo.${batch.kind}`), formatDateTime(batch.createdAt), counts]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  )
}

/** Engelin nedeni: hangi kayıt ya da dosya bekletiyorsa adıyla yazılır. */
function blockText({ block, file, items, itemCount }, t) {
  if (block === 'later')
    return t(file ? 'importUndo.block.later' : 'importUndo.block.laterPlain', { file })
  if (block === 'changed') {
    const names = (items || []).filter(Boolean)
    const total = itemCount ?? names.length
    if (!total) return t('importUndo.block.changedPlain')
    const rest = total - names.length
    const more = rest > 0 ? t('importUndo.block.records', { n: rest }) : ''
    return t('importUndo.block.changed', { names: [...names, more].filter(Boolean).join(', ') })
  }
  return t(`importUndo.block.${block}`)
}

function errorKey(err, applying) {
  if (err?.code === 'IMPORT_UNDO_STALE') return 'importUndo.stale'
  if ([401, 403, 404].includes(err?.status)) return 'importUndo.denied'
  if (err?.status === 409 || err?.status === 423) return 'importUndo.block.protected'
  return applying ? 'importUndo.unknown' : 'importUndo.failed'
}

function Action({ projectId, undoId, kind, onUndone, onBusy }) {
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
  // Gönderilmiş dokümanda gerekçe sunucunun `reasonRequired` yanıtıyla zorunludur. Eski sunucuda hep istenir.
  const reasonRequired = preview?.reasonRequired !== false
  const ready = valid || (!reasonRequired && !reason.trim())
  const run = async (apply) => {
    if (pending.current || (apply && (!ready || !preview?.token || preview.block))) return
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
      else setError(err?.data?.block ? blockText(err.data, t) : t(errorKey(err, apply)))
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
        <Button disabled={busy} onClick={() => run(false)}>
          {t(
            busy
              ? 'importUndo.loading'
              : kind === 'revision'
                ? 'importUndo.revisionOpen'
                : 'importUndo.open',
          )}
        </Button>
        {error && (
          <p role="alert" className="text-ui-err">
            {error}
          </p>
        )}
      </div>
    )
  const { counts, block } = preview
  return (
    <section
      aria-label={t('importUndo.summary')}
      className="basis-full space-y-3 rounded-lg bg-ui-surface-2 p-4 text-[13px] text-ui-text"
    >
      <Summary batch={preview} />
      {block ? (
        <p role="alert" className="text-ui-err">
          {blockText(preview, t)}
        </p>
      ) : (
        <>
          {preview.documentCode && <strong>{preview.documentCode}</strong>}
          {preview.codes?.length > 0 && (
            <p className="break-words">
              {t('importUndo.codes')} · {preview.codes.join(', ')}
            </p>
          )}
          {preview.kind === 'revision' ? (
            <p>{t('importUndo.revisionEffect')}</p>
          ) : (
            <ul className="list-disc space-y-1 ps-5">
              {counts.nodes > 0 && (
                <li>{t(counts.documents ? 'importUndo.removeDoc' : 'importUndo.removeNodes')}</li>
              )}
              {(counts.requirements > 0 || counts.tests > 0) && <li>{t('importUndo.trash')}</li>}
              {counts.links > 0 && <li>{t('importUndo.unlink')}</li>}
              {counts.updates > 0 && <li>{t('importUndo.restore')}</li>}
              <li>{t('importUndo.keep')}</li>
            </ul>
          )}
          <label className="block">
            {t(reasonRequired ? 'importUndo.reason' : 'importUndo.reasonOptional')}
            <textarea
              className="ui-focus mt-1 block w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5"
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
        {!block && (
          <Button
            variant="soft"
            disabled={busy || !ready || !preview.token}
            onClick={() => run(true)}
          >
            {t(
              busy
                ? 'importUndo.applying'
                : preview.kind === 'revision'
                  ? 'importUndo.revisionOpen'
                  : 'importUndo.confirm',
            )}
          </Button>
        )}
        <Button
          disabled={busy}
          onClick={() => {
            setReason('')
            setPreview(null)
          }}
        >
          {t('importUndo.cancel')}
        </Button>
      </div>
    </section>
  )
}

export function ImportUndoAction(props) {
  return <Action key={`${props.projectId}:${props.undoId}`} {...props} />
}

/** Buradan geri alınamayan aktarım: doküman açılır, kaldırma dokümanın kendi menüsündedir. */
function OpenOnly({ projectId, batch }) {
  const { t } = useLang()
  const inRouter = useInRouterContext()
  const to = batch.document && specDocumentPath(projectId, batch.document.id)
  const link = 'ui-focus rounded font-semibold text-ui-accent-soft-fg hover:underline'
  return (
    <div className="space-y-1">
      {to &&
        (inRouter ? (
          <Link to={to} className={link}>
            {t('importUndo.openDoc')}
          </Link>
        ) : (
          <a href={to} className={link}>
            {t('importUndo.openDoc')}
          </a>
        ))}
      <p className="text-ui-text-2">
        {t(batch.kind === 'office' ? 'importUndo.toTrash' : 'importUndo.block.protected')}
      </p>
    </div>
  )
}

function History({ projectId, onUndone, slot = null }) {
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

  const toggle = (
    <Button
      data-icon-only=""
      aria-expanded={open}
      aria-controls={id}
      disabled={busy}
      onClick={() => {
        changePage(0)
        setOpen(!open)
      }}
    >
      <IconHistory size={16} />
      {t('importUndo.history')}
    </Button>
  )

  return (
    <>
      {slot ? createPortal(toggle, slot) : toggle}
      {open && (
        <div id={id}>
          <ListCard
            id={`${id}-title`}
            title={t('importUndo.history')}
            help={t('importUndo.scope')}
            className="text-[13px] text-ui-text"
          >
            {!page && (
              <div className="px-4 py-3">
                <SkeletonRows rows={3} label={t('importUndo.loading')} />
              </div>
            )}
            {page?.error && (
              <p role="alert" className="px-4 py-3">
                {t(page.error)}
              </p>
            )}
            {page?.data?.length === 0 && (
              <EmptyState icon={<IconHistory size={32} />} title={t('importUndo.empty')} />
            )}
            {page?.data?.map((batch) => (
              <fieldset
                key={batch.id}
                disabled={busy}
                className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3 border-t border-ui-line px-4 py-3 first:border-t-0"
              >
                <Summary batch={batch} />
                {batch.undoneAt ? (
                  <p role="status" className="text-ui-ok">
                    {t('importUndo.done')}
                  </p>
                ) : batch.kind === 'office' || batch.undoable === false ? (
                  <OpenOnly projectId={projectId} batch={batch} />
                ) : (
                  <ImportUndoAction
                    projectId={projectId}
                    undoId={batch.id}
                    kind={batch.kind}
                    onUndone={finish}
                    onBusy={setBusy}
                  />
                )}
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2 border-t border-ui-line px-4 py-3 empty:hidden">
              {offset > 0 && (
                <Button disabled={busy} onClick={() => changePage(offset - 20)}>
                  {t('importUndo.previous')}
                </Button>
              )}
              {page?.next != null && (
                <Button disabled={busy} onClick={() => changePage(page.next)}>
                  {t('importUndo.next')}
                </Button>
              )}
            </div>
          </ListCard>
        </div>
      )}
    </>
  )
}

/** `slot`: geçmiş düğmesinin duracağı yer (sayfanın başlık satırı). Yoksa düğme burada çizilir. */
export default function ImportUndoPanel(props) {
  return props.projectId ? <History key={props.projectId} {...props} /> : null
}
