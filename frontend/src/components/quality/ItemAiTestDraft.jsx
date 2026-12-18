import { useAuth } from '../../context/AuthContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import AiTestDraft from './AiTestDraft.jsx'
import { useExpertModule } from '../../hooks/useExpertModules.js'

export default function ItemAiTestDraft({ projectId, requirementId, onCreated }) {
  const { currentUser } = useAuth()
  const scope = useReadAccessScope(projectId)
  // Yapay zekâ uzman modüldür (varsayılan kapalı): kapalıyken test taslağı önerisi sunulmaz.
  const aiOn = useExpertModule('ai', projectId)
  if (!aiOn || !scope.enabled || !requirementId) return null
  return (
    <AiTestDraft
      projectId={projectId}
      requirementId={requirementId}
      viewerId={currentUser.id}
      scopeKey={scope.key}
      onCreated={onCreated}
    />
  )
}
