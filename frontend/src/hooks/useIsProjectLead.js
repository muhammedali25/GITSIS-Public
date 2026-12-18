// ============================================================================
//  useIsProjectLead.js — Etkin projede proje lideri mi? Sağlayıcı yoksa (yalıtılmış bileşen
//  testi ya da erken çizim) false döner; bileşen yalnız seçenek gösterimi için bakar,
//  yetki sınırı sunucudadır.
// ============================================================================
import { useAuth } from '../context/AuthContext.jsx'

export function useIsProjectLead() {
  try {
    // useAuth içinde useContext her çağrıda koşulsuz çalışır; yalnız sağlayıcı yokluğu fırlatır.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return Boolean(useAuth().isProjectLead)
  } catch {
    return false
  }
}
