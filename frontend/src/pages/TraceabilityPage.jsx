// TraceabilityPage.jsx
import { useParams } from 'react-router-dom'
import { MatrixView } from '../components/traceability/MatrixView'
import { useProject } from '../context/ProjectContext.jsx' // Context import edildi
import TraceVisualsSection from '../components/trace-visuals/TraceVisualsSection.jsx'
import { useLang } from '../context/LanguageContext.jsx'

export function TraceabilityPage({ projectId: propProjectId }) {
  const { t } = useLang()
  // 1. URL parametresini al
  const { projectId: routeProjectId } = useParams()

  // 2. Global ProjectContext'ten aktif proje ID'sini al
  const { activeProjectId } = useProject()

  // Öncelik sırası: Prop -> URL Parametresi -> Active Project Context
  const effectiveProjectId = propProjectId || routeProjectId || activeProjectId

  return (
    <div>
      <div className="gx-page-bar mb-3">
        <h1 className="text-base font-bold tracking-tight text-ui-text">{t('mx.pageTitle')}</h1>
      </div>
      <TraceVisualsSection />
      {/* Artık undefined kalma şansı yok! */}
      <MatrixView projectId={effectiveProjectId} />
    </div>
  )
}
