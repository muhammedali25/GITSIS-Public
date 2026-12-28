// ============================================================================
//  DoorsImportPage.jsx — "Klasik DOORS" (sayfa anahtarı: doors-import). İçe aktar merkezinden gelir. Klasik
//  DOORS'un ağ arayüzü yoktur: alışveriş DOSYA iledir (ReqIF / .reqifz / CSV / TSV). Sekmeler: İçe aktar
//  (önizle → seçmeli uygula → sonuç), Eşleme profilleri (yönetici), DOORS'a dışa aktar, DOORS tarafında
//  yapılacaklar (yardım). Profil yönetimi proje lideri ya da `ingest_document` yetkisiyle; sunucu esastır.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Tabs, tabPanelProps } from '../../components/ui/index.js'
import ImportFlowBar from '../../components/importHub/ImportFlowBar.jsx'
import PageBar from '../../components/common/PageBar.jsx'
import { FILL_PAGE, FILL_SCROLL, TAB_STRIP } from '../../components/common/pageClasses.js'
import DoorsImportWizard from '../../components/doors/DoorsImportWizard.jsx'
import DoorsProfileManager from '../../components/doors/DoorsProfileManager.jsx'
import DoorsExportPanel from '../../components/doors/DoorsExportPanel.jsx'
import DoorsGuide from '../../components/doors/DoorsGuide.jsx'
import { listDoorsProfiles } from '../../services/integrationService.js'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'

const TABS = ['import', 'profiles', 'export', 'guide']

export default function DoorsImportPage() {
  const { t } = useLang()
  const { can, isProjectLead } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const [tab, setTab] = useState('import')
  const [handed] = useState(() => takeHandedFileOnce('doors'))
  const [st, setSt] = useState({ loading: true, profiles: [], builtin: [], error: '' })
  const canManage = Boolean(isProjectLead || can('ingest_document'))

  const load = useCallback(async () => {
    try {
      const r = await listDoorsProfiles(projectId)
      setSt({
        loading: false,
        profiles: r?.data || [],
        builtin: r?.builtinAttributes || [],
        error: '',
      })
    } catch (e) {
      setSt({
        loading: false,
        profiles: [],
        builtin: [],
        error: integrationErrorText(e, t, t('int.doors.profile.loadError')),
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])

  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 ${FILL_PAGE}`} data-testid="doors-page">
      <PageBar title={t('int.doors.title')} help={t('int.doors.sub')}>
        <div className="flex min-w-0 max-sm:order-last max-sm:basis-full sm:-my-1">
          <Tabs
            className={TAB_STRIP}
            idPrefix="doors"
            ariaLabel={t('int.doors.title')}
            value={tab}
            onChange={setTab}
            testIdPrefix="doors-tab-"
            tabs={TABS.map((k) => ({ key: k, label: t(`int.doors.tab.${k}`) }))}
          />
        </div>
        <ImportFlowBar flow="doors" />
      </PageBar>
      <div className={`space-y-3 ${FILL_SCROLL}`}>
        {st.error && (
          <p role="alert" className="text-[13px] text-ui-err" data-testid="doors-load-error">
            {st.error}
          </p>
        )}
        <div {...tabPanelProps('doors', tab)} className="outline-none">
          {st.loading ? (
            <p className="text-sm text-ui-text-3">{t('eksikD.loading.doors')}</p>
          ) : tab === 'import' ? (
            <DoorsImportWizard
              projectId={projectId}
              profiles={st.profiles}
              initialFile={handed}
              canDelete={Boolean(can('delete'))}
              canManage={canManage}
            />
          ) : tab === 'profiles' ? (
            <DoorsProfileManager
              projectId={projectId}
              profiles={st.profiles}
              builtinAttributes={st.builtin}
              onChanged={load}
              canManage={canManage}
            />
          ) : tab === 'export' ? (
            <DoorsExportPanel projectId={projectId} profiles={st.profiles} />
          ) : (
            <DoorsGuide />
          )}
        </div>
      </div>
    </div>
  )
}
