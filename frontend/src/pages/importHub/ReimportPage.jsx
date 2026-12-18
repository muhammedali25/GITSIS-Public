// ============================================================================
//  ReimportPage.jsx — "Mevcut gereksinimleri dosyadan güncelle" (sayfa anahtarı: reimport). İçe aktar
//  merkezinden gelir; dosya merkezden devredilebilir. Sihirbaz: components/reimport/ReimportWizard.jsx.
// ============================================================================
import { useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import ImportFlowBar from '../../components/importHub/ImportFlowBar.jsx'
import ReimportWizard from '../../components/reimport/ReimportWizard.jsx'
import { ChainPageHeader } from '../../components/chain/ChainUi.jsx'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'

export default function ReimportPage() {
  const { t } = useLang()
  const { can } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const [handed] = useState(() => takeHandedFileOnce('reimport'))
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="reimport-page">
      <ImportFlowBar flow="reimport" />
      <ChainPageHeader title={t('tpl.reimp.title')} sub={t('tpl.reimp.sub')} />
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-6">
        <ReimportWizard
          projectId={projectId}
          initialFile={handed}
          canDelete={Boolean(can('delete'))}
        />
      </div>
    </div>
  )
}
