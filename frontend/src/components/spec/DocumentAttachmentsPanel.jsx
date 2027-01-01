import { useEffect, useRef, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import UploadClearanceSelect from '../common/UploadClearanceSelect.jsx'
import DocumentPreviewModal from '../common/DocumentPreviewModal.jsx'
import { HeadingSelect } from '../common/FileIntentDialog.jsx'
import { downloadDocument, listDocuments, uploadDocument } from '../../services/dataService.js'
import {
  createDocumentLink,
  deleteDocumentLink,
  getDocumentMap,
} from '../../services/documentMapService.js'
import {
  attachRequirementFile,
  detachFile,
  fileError,
  inlineImage,
  libraryAccept,
  linkFile,
  listFileLinks,
  scanImage,
} from '../../services/fileIntentService.js'
import { specDocumentPath } from '../../utils/routes.js'
import { corruptText, packageState } from '../../utils/corruptFile.js'
import { libraryFile } from '../../utils/libraryFile.js'
import SearchSelect from '../common/SearchSelect.jsx'

export default function DocumentAttachmentsPanel(props) {
  if (!props.open || !props.projectId || !props.doc?.id) return null
  return <Panel key={props.projectId + ':' + props.doc.id} {...props} />
}

function Panel({
  projectId,
  doc,
  nodes = [],
  selectedNode,
  canEdit,
  initialFile,
  onChanged,
  onClose,
  onNavigate,
}) {
  const { t } = useLang()
  const { can } = useAuth()
  const [data, setData] = useState(null)
  const [reload, setReload] = useState(0)
  const [file, setFile] = useState(initialFile || null)
  const [fileId, setFileId] = useState('')
  const [level, setLevel] = useState(1)
  const [heading, setHeading] = useState(selectedNode?.kind === 'heading' ? selectedNode.id : '')
  const [requirementId, setRequirementId] = useState(selectedNode?.requirementId || '')
  const [appendix, setAppendix] = useState('')
  const [preview, setPreview] = useState(null)
  const [remove, setRemove] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    let current = true
    setData(null)
    setError('')
    Promise.all([
      listFileLinks(projectId, doc.id),
      canEdit ? listDocuments(projectId) : Promise.resolve([]),
      getDocumentMap(projectId).catch(() => null),
    ])
      .then(([links, files, map]) => {
        if (current) setData({ links: links.data, files: files.data || files, map })
      })
      .catch((e) => {
        if (current) setError(fileError(t, e))
      })
    return () => {
      current = false
    }
  }, [projectId, doc.id, reload, canEdit, t])

  // Seçilen ya da devralınan dosya açılamıyorsa bağlama düğmeleri çıkmadan bırakılır.
  useEffect(() => {
    if (!file) return undefined
    let current = true
    packageState(file).then((state) => {
      if (!current || state !== 'corrupt') return
      setFile(null)
      setError(corruptText(t, file.name))
    })
    return () => {
      current = false
    }
  }, [file, t])

  const documents = data?.map?.documents || []
  const appendices = (data?.map?.links || []).filter(
    (l) =>
      l.kind === 'appendix' &&
      l.toDocumentId === doc.id &&
      documents.some((d) => d.id === l.fromDocumentId),
  )
  const selected = data?.files.find((f) => f.id === fileId)
  const canUpload = can('write')
  const canUse = Boolean(selected || (file && canUpload))
  const requirements = nodes.filter((node) => node.requirementId && node.requirement)
  const name = file?.name || (selected && libraryFile(selected, t).fileName)
  const choose = (next) => {
    if (!next || busy || !canEdit || !canUpload) return
    if (!libraryAccept.split(',').some((ext) => next.name.toLowerCase().endsWith(ext))) {
      setError(t('fileIntent.invalid', { name: next.name }))
      return
    }
    setFile(next)
    setFileId('')
    setNotice('')
    setError('')
  }
  const change = async (kind, reason) => {
    if (!canEdit || busy || !data) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (kind === 'remove') {
        if (remove.appendix) await deleteDocumentLink(projectId, remove.id, reason)
        else await detachFile(projectId, doc.id, remove.id, reason)
      } else if (kind === 'appendix') {
        await createDocumentLink(projectId, {
          fromDocumentId: appendix,
          toDocumentId: doc.id,
          kind: 'appendix',
        })
        setAppendix('')
      } else {
        let saved = selected
        if (file) {
          if ((await packageState(file)) === 'corrupt') {
            if (!live.current) return
            setFile(null)
            setError(corruptText(t, file.name))
            return
          }
          saved = await uploadDocument(projectId, file, '', undefined, level)
          if (!live.current) return
          if (!saved?.id) throw new Error()
          setFile(null)
          setFileId(saved.id)
          setData((prev) => ({ ...prev, files: [saved, ...prev.files] }))
          setNotice(t('fileIntent.saved'))
        }
        if (kind === 'ocr') {
          onClose()
          onNavigate('ingestion', 'doc=' + encodeURIComponent(saved.id))
          return
        }
        if (kind === 'requirement') await attachRequirementFile(projectId, requirementId, saved.id)
        if (kind === 'link' || kind === 'inline') {
          await linkFile(projectId, doc.id, saved.id, heading, kind === 'inline')
        }
        setFileId('')
      }
      if (!live.current) return
      setRemove(null)
      setNotice(t(kind === 'store' ? 'fileIntent.saved' : 'fileIntent.changed'))
      setReload((n) => n + 1)
      onChanged?.()
    } catch (e) {
      if (kind === 'remove') throw new Error(fileError(t, e), { cause: e })
      if (live.current) setError(fileError(t, e, name))
    } finally {
      if (live.current) setBusy(false)
    }
  }
  const download = async (row) => {
    try {
      const blob = await downloadDocument(projectId, row.id)
      if (!live.current) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = row.fileName
      a.click()
      URL.revokeObjectURL(a.href)
      return true
    } catch (e) {
      setPreview(null)
      setError(fileError(t, e))
    }
  }
  const unlink = (id, name, isDoc = false) => (
    <button
      className="btn-ghost btn-sm"
      type="button"
      disabled={busy}
      onClick={() => setRemove({ id, name, appendix: isDoc })}
    >
      {t('fileIntent.detach')}
    </button>
  )
  return (
    <Modal
      open
      persistent
      onClose={() => !busy && onClose()}
      title={windowTitle(t('fileIntent.attachments'))}
      subtitle={doc.title}
    >
      <div className="space-y-4 text-sm" data-testid="document-attachments">
        {notice && <p role="status">{notice}</p>}
        {error && (
          <p role="alert" className="text-ui-err">
            {error}
          </p>
        )}
        {!data &&
          (error ? (
            <button className="btn-secondary" onClick={() => setReload((n) => n + 1)}>
              {t('app.retry')}
            </button>
          ) : (
            <p>{t('chain.loading')}</p>
          ))}
        {data && (
          <>
            <h3 className="font-semibold">{t('fileIntent.files')}</h3>
            {!data.links.length && <p>{t('fileIntent.empty')}</p>}
            {data.links.map(({ id, file: linked, headingId }) => {
              // Seçerken görünen ad, bağlandıktan sonra da aynı kalır.
              const row = libraryFile(data.files.find((f) => f.id === linked.id) || linked, t)
              return (
                <div
                  key={id}
                  className="flex flex-wrap items-center gap-2 border-b border-ui-line pb-2"
                >
                  <button
                    className="min-w-0 flex-1 break-all text-left underline"
                    onClick={() => setPreview(row)}
                  >
                    {row.fileName}
                  </button>
                  <span>{nodes.find((n) => n.id === headingId)?.heading}</span>
                  <button className="btn-ghost btn-sm" onClick={() => download(row)}>
                    {t('docs.download')}
                  </button>
                  {canEdit && unlink(id, row.fileName)}
                </div>
              )
            })}
            {canEdit && (
              <fieldset disabled={busy} className="space-y-3 rounded-lg border border-ui-line p-3">
                <label className="block">
                  {t('fileIntent.library')}
                  <SearchSelect
                    className="input mt-1 w-full"
                    value={fileId}
                    onChange={(e) => {
                      setFile(null)
                      setFileId(e.target.value)
                      setError('')
                      setNotice('')
                    }}
                  >
                    <option value="">{t('fileIntent.choose')}</option>
                    {data.files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {libraryFile(f, t).fileName}
                      </option>
                    ))}
                  </SearchSelect>
                </label>
                {canUpload && (
                  <label
                    className="block cursor-pointer rounded-md border border-dashed border-ui-line p-3"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (e.dataTransfer.files.length !== 1) return setError(t('importUx.oneFile'))
                      choose(e.dataTransfer.files[0])
                    }}
                  >
                    {file?.name || t('fileIntent.drop')}
                    <input
                      type="file"
                      className="block w-full"
                      accept={libraryAccept}
                      onChange={(e) => {
                        choose(e.target.files[0])
                        e.target.value = ''
                      }}
                    />
                  </label>
                )}
                {file && (
                  <label>
                    {t('docs.uploadClearance')}
                    <UploadClearanceSelect value={level} onChange={setLevel} className="input" />
                  </label>
                )}
                <HeadingSelect nodes={nodes} value={heading} onChange={setHeading} />
                <div className="flex flex-wrap gap-2">
                  {file && (
                    <button
                      className="btn-secondary"
                      disabled={!canUpload}
                      onClick={() => change('store')}
                    >
                      {t('fileIntent.store')}
                    </button>
                  )}
                  <button className="btn-primary" disabled={!canUse} onClick={() => change('link')}>
                    {t('fileIntent.link')}
                  </button>
                  {inlineImage(name) &&
                    (!doc.type?.nodeKinds?.length || doc.type.nodeKinds.includes('text')) && (
                      <button
                        className="btn-secondary"
                        disabled={!canUse || !heading}
                        onClick={() => change('inline')}
                      >
                        {t('fileIntent.inline')}
                      </button>
                    )}
                  {scanImage(name) && can('ingest_document') && onNavigate && (
                    <button
                      className="btn-secondary"
                      disabled={!canUse}
                      onClick={() => change('ocr')}
                    >
                      {t('fileIntent.ocr')}
                    </button>
                  )}
                </div>
                {canUse && canUpload && requirements.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <select
                      className="input min-w-0 flex-1"
                      aria-label={t('fileIntent.req')}
                      value={requirementId}
                      onChange={(e) => setRequirementId(e.target.value)}
                    >
                      <option value="">{t('fileIntent.req')}</option>
                      {requirements.map(({ requirementId: id, requirement }) => (
                        <option key={id} value={id}>
                          {requirement.text_id} — {requirement.title}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn-secondary"
                      disabled={!requirements.some((n) => n.requirementId === requirementId)}
                      onClick={() => change('requirement')}
                    >
                      {t('fileIntent.requirement')}
                    </button>
                  </div>
                )}
              </fieldset>
            )}
            <h3 className="font-semibold">{t('fileIntent.appendices')}</h3>
            {!data.map ? (
              <p role="alert">{t('fileIntent.failed')}</p>
            ) : (
              !appendices.length && <p>{t('fileIntent.empty')}</p>
            )}
            {appendices.map((link) => {
              const other = documents.find((d) => d.id === link.fromDocumentId)
              return (
                <div className="flex items-center gap-2" key={link.id}>
                  <a href={specDocumentPath(projectId, other.id)} className="flex-1 underline">
                    {other.code} — {other.title}
                  </a>
                  {canEdit && data.map.canEdit && unlink(link.id, other.title, true)}
                </div>
              )
            })}
            {canEdit && data.map?.canEdit && (
              <div className="flex flex-wrap gap-2">
                <select
                  className="input min-w-0 flex-1"
                  aria-label={t('fileIntent.appendices')}
                  value={appendix}
                  disabled={busy}
                  onChange={(e) => setAppendix(e.target.value)}
                >
                  <option value="">{t('fileIntent.choose')}</option>
                  {documents
                    .filter(
                      (d) => d.id !== doc.id && !appendices.some((l) => l.fromDocumentId === d.id),
                    )
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.title}
                      </option>
                    ))}
                </select>
                <button
                  className="btn-secondary"
                  disabled={!appendix || busy}
                  onClick={() => change('appendix')}
                >
                  {t('fileIntent.addAppendix')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {preview && (
        <DocumentPreviewModal
          open
          doc={preview}
          projectId={projectId}
          onClose={() => setPreview(null)}
          onDownload={download}
        />
      )}
      {remove && (
        <ReasonModal
          open
          title={t('fileIntent.detach')}
          itemLabel={remove.name}
          hint={t('fileIntent.detachHint')}
          placeholder={t('fileIntent.reason')}
          confirmLabel={t('fileIntent.detach')}
          onClose={() => setRemove(null)}
          onConfirm={(reason) => change('remove', reason)}
        />
      )}
    </Modal>
  )
}
