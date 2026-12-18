// Toplu yazan içe alma akışları (Word gidiş-dönüş, dosyadan güncelleme, DOORS) servisle yazar:
// başarılı uygulamadan SONRA proje koleksiyonları ve belge kapsamı önbelleği tek yerden tazelenir.
import { useCallback } from 'react'
import { useAppOptional } from '../context/AppContext.jsx'
import { invalidateDocumentScope } from './useDocumentScope.js'

export default function useRefreshAfterImport(projectId) {
  const app = useAppOptional()
  const refresh = app?.refresh
  return useCallback(() => {
    invalidateDocumentScope(projectId)
    // Yazma başarılıdır; tazeleme hatası içe alma sonucunu bozmaz.
    Promise.resolve(refresh?.()).catch(() => {})
  }, [projectId, refresh])
}
