// ============================================================================
//  ItemExternalLinks.jsx — Gereksinim ayrıntı panelinin "Dış bağlar" sekmesi: öğenin bağlarını okuyan kanca +
//  ExternalLinksPanel. (Kusur paneli aynı paneli kendi kancasıyla kullanır: DefectPanel.)
// ============================================================================
import useItemIntegration from '../../hooks/useItemIntegration.js'
import ExternalLinksPanel from './ExternalLinksPanel.jsx'

export default function ItemExternalLinks({ projectId, entityType, entityId, canWrite }) {
  const integration = useItemIntegration(projectId, entityType, entityId)
  return (
    <ExternalLinksPanel
      projectId={projectId}
      entityType={entityType}
      entityId={entityId}
      canWrite={canWrite}
      integration={integration}
    />
  )
}
