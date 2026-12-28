// ============================================================================
//  ImportFlowBar.jsx — İçe aktar merkezinden gelinen akış sayfalarında merkeze dönüş bağı. Başlık
//  satırının sağında durur; akışın adı zaten başlıkta yazdığı için yalnız ekran okuyucuya verilir.
// ============================================================================
import { IconArrowLeft } from '../common/Icons.jsx'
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
      className="relative ml-auto flex items-center text-[13px]"
    >
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault()
          navigate(href)
        }}
        data-testid="import-flow-back"
        className="gx-hit ui-focus inline-flex items-center gap-1.5 rounded font-semibold text-ui-accent-soft-fg hover:underline"
      >
        <IconArrowLeft size={16} />
        {t('nav2.imp.title')}
      </a>
      <span aria-current="page" className="sr-only">
        {t(`nav2.imp.flow.${flow}.title`)}
      </span>
    </nav>
  )
}

export default function ImportFlowBar({ flow }) {
  return useInRouterContext() ? <Bar flow={flow} /> : null
}
