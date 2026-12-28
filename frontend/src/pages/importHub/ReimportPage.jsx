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
import PageBar from '../../components/common/PageBar.jsx'
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'

export default function ReimportPage() {
  const { t } = useLang()
  const { can } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const [handed] = useState(() => takeHandedFileOnce('reimport'))
  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 ${FILL_PAGE}`} data-testid="reimport-page">
      <PageBar title={t('tpl.reimp.title')} help={t('tpl.reimp.sub')}>
        <ImportFlowBar flow="reimport" />
      </PageBar>
      <div className={FILL_SCROLL}>
        <ReimportWizard
          projectId={projectId}
          initialFile={handed}
          canDelete={Boolean(can('delete'))}
        />
      </div>
    </div>
  )
}
