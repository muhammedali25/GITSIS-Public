// Müşteri belgeleri listesi; uyum ve izlenebilirlik sayfalarının seçicisi.
// V6 (S13): seçim rol adına göre değil belge tipi verisine göre yapılır — uyumu izlenen tiplerdeki
// belgeler (features.complianceTracked; rol varsayılanı yalnız müşteri belgesi). Sunucudaki uyum
// matrisi ve izlenebilirlik matrisinin başlangıç kümesi de aynı kuraldır (chainReports / compliance).
// `feature: null` tek belge uyum raporu için tüm okunabilir belgeleri getirir.
// İsteğe bağlı `feature: 'acceptsIngestion'` içe alma hedeflerini seçer. `listed` burada bakılmaz:
// sunucu matrisleri liste dışı tipteki uyum belgesini de kapsar, seçici aynı kümeyi gösterir.
import { useEffect, useState } from 'react'
import * as chain from '../../services/chainService.js'
import { featuresOf } from '../../utils/docTypeFeatures.js'

/** Belge, seçicinin özelliğini taşıyan bir tipte mi. Tipi bilinmeyen belge elenir. */
export function isCustomerDoc(doc, feature = 'complianceTracked') {
  return Boolean(doc?.type) && featuresOf(doc.type)[feature] === true
}

export function useCustomerDocs(projectId, { feature = 'complianceTracked' } = {}) {
  const [state, setState] = useState({ docs: [], loading: true, error: null })
  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true }))
    chain
      .listSpecDocuments(projectId)
      .then(
        (r) =>
          live &&
          setState({
            docs: (r?.data || []).filter((d) => feature === null || isCustomerDoc(d, feature)),
            loading: false,
            error: null,
          }),
      )
      .catch((e) => live && setState({ docs: [], loading: false, error: e }))
    return () => {
      live = false
    }
  }, [projectId, feature])
  return state
}
