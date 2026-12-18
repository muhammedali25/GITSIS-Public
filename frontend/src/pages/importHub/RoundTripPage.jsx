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
import { ChainPageHeader } from '../../components/chain/ChainUi.jsx'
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
    <div className="flex min-h-0 flex-1 flex-col" data-testid="roundtrip-page">
      <ImportFlowBar flow="roundTrip" />
      <ChainPageHeader title={t('tpl.rt.title')} sub={t('tpl.rt.sub')} />
      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 pb-6">
        <div className="max-w-md">
          <label htmlFor="rt-doc" className="mb-1 block text-xs font-semibold text-ui-text-2">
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
            <p className="mt-1 text-[12px] text-ui-info">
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
