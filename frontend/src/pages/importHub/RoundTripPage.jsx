// ============================================================================
//  RoundTripPage.jsx — "Dış incelemeden dönen Word dosyası" (sayfa anahtarı: roundtrip). İçe aktar
//  merkezinden gelir (dosyada gitsis içerik denetimleri sezilince önerilir): önce belge seçilir, sonra
//  aynı gidiş-dönüş paneli (dışa aktar / içe al / geçmiş) çalışır. Belge URL'de: ?doc=<belge>.
//  Dosya merkezden devredilmişse seçilen belgeye otomatik yüklenir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Select } from '../../components/ui/index.js'
import ImportFlowBar from '../../components/importHub/ImportFlowBar.jsx'
import RoundTripLoader from '../../components/roundtrip/RoundTripLoader.jsx'
import PageBar from '../../components/common/PageBar.jsx'
import { FILL_PAGE, FILL_SCROLL } from '../../components/common/pageClasses.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { takeHandedFileOnce } from '../../utils/importHandoff.js'
import { canApplyRoundTrip } from '../../utils/templateUtils.js'

export default function RoundTripPage() {
  const { t } = useLang()
  const { can } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const [params, setParams] = useSearchParams()
  const [docs, setDocs] = useState([])
  const [handed] = useState(() => takeHandedFileOnce('roundtrip'))
  const docId = params.get('doc') || ''
  const doc = docs.find((d) => d.id === docId) || null
  useEffect(() => {
    let off = false
    Promise.resolve(listSpecDocuments(projectId))
      .then((r) => !off && setDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId])
  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-3 ${FILL_PAGE}`} data-testid="roundtrip-page">
      <PageBar title={t('tpl.rt.title')} help={t('tpl.rt.sub')}>
        <ImportFlowBar flow="roundTrip" />
      </PageBar>
      <div className={`space-y-3 ${FILL_SCROLL}`}>
        <div className="card grid items-start gap-x-6 gap-y-2 p-4 lg:grid-cols-2">
          <label htmlFor="rt-doc" className="text-[13px] font-semibold leading-8 text-ui-text">
            {t('tpl.rt.pickDoc')}
          </label>
          <Select
            id="rt-doc"
            value={docId}
            onChange={(e) =>
              setParams(e.target.value ? { doc: e.target.value } : {}, { replace: true })
            }
            data-testid="rt-doc-select"
          >
            <option value="">{t('tpl.rt.pickDoc.none')}</option>
            {docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.title}
              </option>
            ))}
          </Select>
          {handed && !doc && (
            <p className="text-[13px] text-ui-text-2 lg:col-start-2">
              {t('tpl.rt.handed', { name: handed.name })}
            </p>
          )}
        </div>
        {doc && (
          <RoundTripLoader
            key={doc.id}
            projectId={projectId}
            doc={doc}
            canApply={canApplyRoundTrip(can)}
            initialFile={handed}
          />
        )}
      </div>
    </div>
  )
}
