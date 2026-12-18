// ============================================================================
//  useSafeAuth.js — AuthContext'i sağlayıcı yokken de (yalıtılmış bileşen testi) güvenle okur:
//  yetki yok sayılır. Yetki sınırı sunucudadır; bileşen yalnız seçenek gösterimi için bakar.
// ============================================================================
import { useAuth } from '../context/AuthContext.jsx'

const NONE = { can: () => false, currentUser: null, isProjectLead: false }

export function useSafeAuth() {
  try {
    // useAuth içinde useContext her çağrıda koşulsuz çalışır; yalnız sağlayıcı yokluğu fırlatır.
    return useAuth() || NONE
  } catch {
    return NONE
  }
}
