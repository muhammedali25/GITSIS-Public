import { createPortal } from 'react-dom'
import { windowTitle } from '../../../utils/uiHeading.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import Modal from '../../common/Modal.jsx'
import DocumentTimeline from './DocumentTimeline.jsx'

// Opened from the "…" menu of the editor. Switching inspection modes would tear down
// an active editor, so its session and unsaved draft stay mounted while the events are read.
export default function OfficeHistoryDialog({ projectId, doc, open, onClose }) {
  const { t } = useLang()
  const { paused } = useDocumentWindow()
  if (!open || paused) return null
  const label = doc.documentNumber || doc.code || doc.id
  return createPortal(
    <Modal
      open
      title={windowTitle(t('docHistory.timeline'))}
      subtitle={[label, doc.title].filter(Boolean).join(' · ')}
      onClose={onClose}
      maxWidth="max-w-3xl"
    >
      <p className="text-xs text-ui-text-2">{t('docHistory.savedEvents')}</p>
      <p className="mb-3 text-xs text-ui-text-2">{t('docHistory.officeWindowHint')}</p>
      <DocumentTimeline projectId={projectId} docId={doc.id} doc={doc} documentLabel={label} />
    </Modal>,
    document.body,
  )
}
