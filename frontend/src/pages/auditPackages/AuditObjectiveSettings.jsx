import { AuditError } from './AuditPackageParts.jsx'
import { ObjectiveCatalog } from './AuditObjectives.jsx'
import useAuditPackageAccess from './useAuditPackageAccess.js'

export default function AuditObjectiveSettings({ projectId }) {
  const access = useAuditPackageAccess(projectId)
  if (!access.enabled) return null
  if (!access.canRead) return <AuditError error={{ code: 'PERMISSION_DENIED' }} />
  return <ObjectiveCatalog key={access.key} projectId={projectId} />
}
