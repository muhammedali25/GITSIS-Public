import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { listSpecDocuments, specErrorText } from '../../services/specDocumentsService.js'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { invalidateSpecDocuments } from './useSpecResources.js'
import OutlineStart from './OutlineStart.jsx'
import { outlineError, useOutlineStart } from './useOutlineStart.js'
import { windowTitle } from '../../utils/uiHeading.js'

export default function OutlineAppendDialog(props) {
  const { open, projectId, document: doc } = props
  if (!open || !projectId || !doc?.id) return null
  return <Append key={projectId + '/' + doc.id} {...props} />
}

function Append({ projectId, document: doc, documents, initialFile, onClose, onApplied }) {
  const { t } = useLang()
  const [list, setList] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const model = useOutlineStart({
    open: true,
    projectId,
    targetId: doc.id,
    level: doc.clearanceLevel,
    startTemplate: Boolean(initialFile),
    initialFile,
  })
  useEffect(() => {
    if (documents) return
    let live = true
    listSpecDocuments(projectId).then(
      (res) => {
        if (live) setList(res.data)
      },
      (err) => {
        if (live) setError(specErrorText(err, t))
      },
    )
    return () => {
      live = false
    }
  }, [documents, projectId, t])

  async function append() {
    if (pending.current || model.mode === 'blank' || !model.valid) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await model.save()
    } catch (err) {
      pending.current = false
      setError(outlineError(err, t) || specErrorText(err, t))
      setBusy(false)
      return
    }
    invalidateSpecDocuments(projectId)
    onClose()
    onApplied?.()
  }

  return (
    <Modal
      open
      persistent
      title={windowTitle(t('outline.append'))}
      onClose={busy ? () => {} : onClose}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={append}
            disabled={!model.valid || !model.count}
            loading={busy}
          >
            {t('outline.add')}
          </Button>
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-ui-text-2">{t('outline.appendHelp', { title: doc.title })}</p>
      <OutlineStart model={model} documents={documents || list} targetId={doc.id} disabled={busy} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-ui-err">
          {error}
        </p>
      )}
    </Modal>
  )
}
