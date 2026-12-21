import DeriveDialog from '../spec/DeriveDialog.jsx'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { useApp } from '../../context/AppContext.jsx'

export default function DeriveChildDialog({ parent, onClose, onDone }) {
  const { projectId, components, refresh } = useApp()
  const { documents, loading, error } = useSpecDocuments(projectId, Boolean(parent))
  if (!parent) return null
  return (
    <DeriveDialog
      open
      projectId={projectId}
      sources={[
        {
          requirementId: parent.id,
          type: parent.type,
          text_id: parent.text_id,
          locked: parent.locked,
        },
      ]}
      documents={documents}
      documentsLoading={loading}
      documentsError={error}
      components={components}
      onClose={onClose}
      onDone={onDone || refresh}
    />
  )
}
