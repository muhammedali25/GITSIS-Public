// ============================================================================
//  ImportFlowBar.jsx — İçe aktar merkezinden (K-1) gelinen akış sayfalarının üstündeki iz:
//  "İçe aktar › <akış adı>". Akışlar tutarlı adlarla (nav2.imp.flow.<akış>.title) anılır ve merkeze
//  geri dönüş sağlar; sayfaların kendi adresleri (derin bağlar) değişmez.
// ============================================================================
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { projectPath } from '../../utils/routes.js'

function Bar({ flow }) {
  const { t } = useLang()
  const { activeProjectId } = useProject()
  const navigate = useNavigate()
  if (!activeProjectId) return null
  const href = projectPath(activeProjectId, 'import')
  return (
    <nav
      aria-label={t('nav2.imp.flowBar')}
      data-testid="import-flow-bar"
      className="mb-2 flex items-center gap-1.5 px-4 pt-2 text-xs text-ui-text-3"
    >
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault()
          navigate(href)
        }}
        data-testid="import-flow-back"
        className="ui-focus rounded font-semibold text-ui-accent-soft-fg hover:underline"
      >
        {t('nav2.imp.title')}
      </a>
      <span aria-hidden="true">›</span>
      <span aria-current="page" className="font-semibold text-ui-text-2">
        {t(`nav2.imp.flow.${flow}.title`)}
      </span>
    </nav>
  )
}

export default function ImportFlowBar({ flow }) {
  return useInRouterContext() ? <Bar flow={flow} /> : null
}
