// ============================================================================
//  useProjectName.js — Açık projenin adı (harita dışa aktarma dosya adı için). ProjectProvider
//  dışında (yalın sayfa testleri) useProject hata fırlatır: o zaman boş ad döner.
//  useProject içindeki useContext her çizimde koşulsuz çağrılır; kanca sırası kararlıdır.
// ============================================================================
import { useProject } from '../../context/ProjectContext.jsx'

export function useProjectName() {
  try {
    return useProject().activeProject?.name || ''
  } catch {
    return ''
  }
}

export default useProjectName
