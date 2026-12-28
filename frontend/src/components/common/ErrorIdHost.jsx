// ============================================================================
//  ErrorIdHost.jsx — Basarisiz her API cagrisinin istek kimligini (backend
//  `requestId` / X-Request-Id) kucuk, kopyalanabilir bir etiket olarak gosterir:
//  "Hata kodu: …". Kullanici bu kodu destege iletir. 15 sn sonra (ya da X ile)
//  kapanir. YALNIZ beklenmeyen hatalar (5xx) icin gosterilir; islenen 4xx
// yanitlari, 401 (oturum) ve beklenen durumlar (AI kapali) gosterilmez.
// ============================================================================
import Mark from './Mark.jsx'
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { API_ERROR_EVENT } from '../../utils/notify.js'
import RequestId from './RequestId.jsx'

const LIFETIME_MS = 15000

export default function ErrorIdHost() {
  const { t } = useLang()
  const [current, setCurrent] = useState(null)

  useEffect(() => {
    let timer = null
    const onError = (e) => {
      const { requestId, status } = e.detail || {}
      if (!requestId || !(status >= 500)) return
      setCurrent({ requestId, status })
      clearTimeout(timer)
      timer = setTimeout(() => setCurrent(null), LIFETIME_MS)
    }
    window.addEventListener(API_ERROR_EVENT, onError)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(API_ERROR_EVENT, onError)
    }
  }, [])

  if (!current) return null
  return (
    <div
      role="status"
      data-testid="error-id-host"
      className="pointer-events-auto fixed bottom-4 left-4 z-[100] flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
    >
      <RequestId id={current.requestId} className="!mt-0" />
      <button
        type="button"
        onClick={() => setCurrent(null)}
        aria-label={t('common.close')}
        className="min-w-6 text-slate-400 hover:text-slate-600"
      >
        <Mark>×</Mark>
      </button>
    </div>
  )
}
