// ============================================================================
//  ResetGate.jsx — `?reset` adresi (FE-31): yalniz uygulamanin KENDI yerel
//  verisini (gitsis_ anahtarlari) siler ve ONCE onay ister. Onay penceresi
//  window.confirm degil, ortak ConfirmModal'dir. Iptal edilirse hicbir sey
//  silinmez; parametre adresten kaldirilir.
// ============================================================================
import { useState } from 'react'
import { ConfirmModal } from './ConfirmModal.jsx'
import { logoutRefresh } from '../../services/authService.js'
import { readProfile } from '../../services/sessionStore.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { clearAppStorage, hasResetParam, stripResetParam } from '../../utils/workspaceStorage.js'

export default function ResetGate({ children }) {
  const { t } = useLang()
  const [pending, setPending] = useState(() => hasResetParam())
  if (!pending) return children
  const finish = (clear) => {
    if (clear) {
      // AUTH-32: yerel veriyi silmeden once sunucudaki refresh token'i iptal et
      // (best-effort); aksi halde silinen oturum sunucuda 7 gun gecerli kalirdi.
      // T2-D: belirtec HttpOnly cerezde; cikis istegi cerezi de siler.
      if (readProfile()) logoutRefresh().catch(() => {})
      clearAppStorage()
    }
    stripResetParam()
    setPending(false)
  }
  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950">
      <ConfirmModal
        open
        title={t('reset.title')}
        message={t('reset.message')}
        confirmLabel={t('reset.confirm')}
        onConfirm={() => finish(true)}
        onClose={() => finish(false)}
      />
    </div>
  )
}
