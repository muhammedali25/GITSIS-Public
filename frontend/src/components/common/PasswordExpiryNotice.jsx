// ============================================================================
//  PasswordExpiryNotice.jsx — Parola süresi yaklaşınca (giriş yanıtı `passwordExpiresSoon`, 16 §2) çalışma
//  alanının üstünde uyarı şeridi; "Hesabım" parola kartına götürür. Kapatılabilir (oturum boyunca).
// ============================================================================
import { useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { formatDateTime } from '../../utils/format.js'

export default function PasswordExpiryNotice({ onAccount }) {
  const { currentUser } = useAuth()
  const { t } = useLang()
  const [hidden, setHidden] = useState(false)
  if (hidden || !currentUser?.passwordExpiresSoon) return null
  return (
    <div
      role="status"
      data-testid="password-expiry-notice"
      className="flex flex-wrap items-center gap-2 border-b border-ui-warn/40 bg-ui-warn-bg px-4 py-1.5 text-[13px] text-ui-text"
    >
      <span aria-hidden="true">⏳</span>
      <span>
        {t('s10.pw.expiresSoon', { when: formatDateTime(currentUser.passwordExpiresAt) })}
      </span>
      <Button
        size="sm"
        className="ml-auto"
        onClick={onAccount}
        data-testid="password-expiry-account"
      >
        {t('s10.pw.changeNow')}
      </Button>
      <Button size="sm" onClick={() => setHidden(true)}>
        {t('common.close')}
      </Button>
    </div>
  )
}
