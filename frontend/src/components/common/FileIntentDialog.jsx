import { useEffect, useRef, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { listRequirements, uploadDocument } from '../../services/dataService.js'
import { getSpecDocument, listSpecDocuments } from '../../services/specDocumentsService.js'
import {
  attachRequirementFile,
  fileError,
  inlineImage,
  linkFile,
  scanImage,
  spreadsheet,
} from '../../services/fileIntentService.js'
import { corruptText, packageState } from '../../utils/corruptFile.js'
import UploadClearanceSelect from './UploadClearanceSelect.jsx'
import Modal from './Modal.jsx'
import SearchSelect from './SearchSelect.jsx'

export function HeadingSelect({ nodes, value, onChange, required = false }) {
  const { t } = useLang()
  return (
    <label className="block text-sm">
      {t('fileIntent.heading')}
      <select
        className="input mt-1 w-full"
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t(required ? 'fileIntent.chooseHeading' : 'fileIntent.whole')}</option>
        {nodes
          .filter((n) => n.kind === 'heading')
          .map((n) => (
            <option key={n.id} value={n.id}>
              {n.sectionNumber} {n.heading}
            </option>
          ))}
      </select>
    </label>
  )
}

export default function FileIntentDialog({
  file,
  storedFile,
  initialAction,
  onClose,
  onNavigate,
  onChanged,
}) {
  const { activeProjectId } = useProject()
  const originalProject = useRef(activeProjectId)
  if (!activeProjectId || activeProjectId !== originalProject.current) return null
  return (
    <IntentForm
      key={activeProjectId}
      projectId={activeProjectId}
      {...{ file, storedFile, initialAction, onClose, onNavigate, onChanged }}
    />
  )
}

function IntentForm({
  projectId,
  file,
  storedFile,
  initialAction,
  onClose,
  onNavigate,
  onChanged,
}) {
  const { t } = useLang()
  const { can } = useAuth()
  const [stored, setStored] = useState(storedFile)
  const [action, setAction] = useState(initialAction || (storedFile ? 'link' : 'store'))
  const [level, setLevel] = useState(1)
  const [target, setTarget] = useState('')
  const [items, setItems] = useState([])
  const [nodes, setNodes] = useState([])
  const [heading, setHeading] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const live = useRef(false)
  const docAction = action === 'link' || action === 'inline'
  const needsTarget = docAction || action === 'requirement'
  const name = stored?.fileName || file?.name
  const canUpload = can('write')
  const canManage = can('manage_documents')
  const choices = [
    ...(!storedFile ? ['store'] : []),
    'link',
    ...(inlineImage(name) ? ['inline'] : []),
    ...(canUpload ? ['requirement'] : []),
    ...(scanImage(name) && can('ingest_document') && onNavigate ? ['ocr'] : []),
  ]
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    if (!needsTarget) return
    let current = true
    setLoading(true)
    const task = docAction ? listSpecDocuments(projectId) : listRequirements(projectId)
    task
      .then((res) => {
        if (!current) return
        const rows = Array.isArray(res) ? res : res.data || []
        setItems(
          docAction
            ? rows.filter(({ type, rights, narrativeLocked }) => {
                if (narrativeLocked || (rights && !canManage && !rights.canEditContent))
                  return false
                return (
                  action !== 'inline' || !type?.nodeKinds?.length || type.nodeKinds.includes('text')
                )
              })
            : rows,
        )
      })
      .catch((e) => {
        if (current) setError(fileError(t, e))
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [projectId, needsTarget, docAction, action, canManage, t])
  useEffect(() => {
    if (!target || !docAction) return
    let current = true
    setLoading(true)
    getSpecDocument(projectId, target)
      .then((data) => {
        if (current) setNodes(data.nodes || [])
      })
      .catch((e) => {
        if (current) {
          setTarget('')
          setError(fileError(t, e))
        }
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [projectId, target, docAction, t])

  const disabled =
    !projectId ||
    busy ||
    loading ||
    (!stored && !canUpload) ||
    !choices.includes(action) ||
    (needsTarget && !target) ||
    (action === 'inline' && !heading)
  const apply = async () => {
    if (disabled) return
    setBusy(true)
    setError('')
    try {
      if (!stored && (await packageState(file)) === 'corrupt') {
        if (live.current) setError(corruptText(t, name))
        return
      }
      const saved = stored || (await uploadDocument(projectId, file, '', undefined, level))
      if (!live.current) return
      if (!saved?.id) throw new Error()
      setStored(saved)
      if (action === 'store' || action === 'ocr') {
        onClose()
        onNavigate?.(
          action === 'store' ? 'document-library' : 'ingestion',
          (action === 'store' ? 'file=' : 'doc=') + encodeURIComponent(saved.id),
        )
        return
      }
      if (docAction) {
        const result = await linkFile(projectId, target, saved.id, heading, action === 'inline')
        if (!live.current) return
        const query = new URLSearchParams({ doc: target })
        if (result.nodeId || heading) query.set('node', result.nodeId || heading)
        onNavigate?.('spec-document', query.toString())
      } else {
        await attachRequirementFile(projectId, target, saved.id)
      }
      if (!live.current) return
      onChanged?.()
      onClose()
    } catch (e) {
      if (live.current) setError(fileError(t, e, name))
    } finally {
      if (live.current) setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      onClose={() => !busy && onClose()}
      title={windowTitle(t('fileIntent.use'))}
      subtitle={name}
    >
      <fieldset disabled={busy} className="space-y-4 text-sm">
        <label className="block">
          {t('fileIntent.purpose')}
          <select
            className="input mt-1 w-full"
            value={action}
            onChange={(e) => {
              setAction(e.target.value)
              setItems([])
              setNodes([])
              setTarget('')
              setHeading('')
              setLoading(false)
              setError('')
            }}
          >
            {choices.map((key) => (
              <option key={key} value={key}>
                {t(`fileIntent.${key}`)}
              </option>
            ))}
          </select>
        </label>
        {!stored && (
          <label className="block">
            {t('docs.uploadClearance')}
            <UploadClearanceSelect
              className="input mt-1 w-full"
              value={level}
              onChange={setLevel}
            />
          </label>
        )}
        {!stored && (
          <p>{t(spreadsheet(name) ? 'fileIntent.sheetHint' : 'fileIntent.storeFirst')}</p>
        )}
        {stored && !storedFile && <p role="status">{t('fileIntent.saved')}</p>}
        {needsTarget && (
          <label className="block">
            {t(docAction ? 'fileIntent.doc' : 'fileIntent.req')}
            <SearchSelect
              className="input mt-1 w-full"
              value={target}
              disabled={loading}
              onChange={(e) => {
                setTarget(e.target.value)
                setHeading('')
                setNodes([])
                setError('')
              }}
            >
              <option value="">{t(loading ? 'chain.loading' : 'fileIntent.choose')}</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code || item.text_id} — {item.title}
                  {docAction &&
                    ['text', 'design', 'analysis', 'structured'].includes(
                      item.type?.authoringPurpose,
                    ) &&
                    ' · ' + t('fileIntent.textDoc')}
                </option>
              ))}
            </SearchSelect>
          </label>
        )}
        {needsTarget && !loading && !error && !items.length && <p>{t('fileIntent.noTargets')}</p>}
        {docAction && target && (
          <HeadingSelect
            nodes={nodes}
            value={heading}
            onChange={setHeading}
            required={action === 'inline'}
          />
        )}
        {action === 'inline' && target && !loading && !nodes.some((n) => n.kind === 'heading') && (
          <p>{t('fileIntent.noHeading')}</p>
        )}
        {error && (
          <p role="alert" className="text-ui-err">
            {error}
          </p>
        )}
        <button type="button" className="btn-primary" disabled={disabled} onClick={apply}>
          {t(busy ? 'chain.loading' : `fileIntent.${action}`)}
        </button>
      </fieldset>
    </Modal>
  )
}
