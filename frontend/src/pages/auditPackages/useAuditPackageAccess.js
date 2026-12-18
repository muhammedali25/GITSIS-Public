import { useAuth } from '../../context/AuthContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'

export default function useAuditPackageAccess(projectId) {
  const auth = useAuth()
  const access = useReadAccessScope(projectId)
  return {
    ...access,
    canRead: auth.can('read'),
    isProjectLead: auth.isProjectLead,
  }
}
