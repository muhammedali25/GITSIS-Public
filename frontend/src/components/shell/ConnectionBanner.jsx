// ============================================================================
//  ConnectionBanner.jsx — Bağlantı çubuğu (madde 26): ağ hatası ya da çevrimdışı iken ince bir
//  üst çubuk "Bağlantı yok — yeniden deneniyor" + "Yeniden dene"; /api/health geri çekilmeyle
//  (2 s, 4 s, 8 s ... en çok 30 s) yoklanır; dönünce kısa süre "Bağlantı geri geldi" gösterilir.
//  Tek bir iptal edilmiş istek (ERR_CANCELED) ya da zaman aşımı uyarı DOĞURMAZ; ağ hatasında
//  önce sağlık ucu yoklanır, yanıt yoksa çubuk açılır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { http } from '../../services/apiClient.js'
import { probeHealth } from '../../services/shellPlusService.js'
import '../../styles/shell-plus.css'

/** Axios hatası gerçek bir ağ kopukluğu mu? (iptal, zaman aşımı ve sunucu yanıtları değil) */
export function isNetworkFailure(err) {
  if (!err || err.response) return false
  if (err.code === 'ERR_CANCELED' || err.name === 'CanceledError') return false
  return err.code === 'ERR_NETWORK' || err.message === 'Network Error'
}

export const backoffDelay = (attempt, base = 2000, max = 30000) =>
  Math.min(max, base * 2 ** Math.max(0, attempt))

export default function ConnectionBanner({
  onStatus,
  probe = probeHealth,
  baseMs = 2000,
  maxMs = 30000,
  restoredMs = 3000,
}) {
  const { t } = useLang()
  const [status, setStatus] = useState('ok') // 'ok' | 'down' | 'restored'
  const [busy, setBusy] = useState(false)
  const attempt = useRef(0)
  const timer = useRef(null)
  const restoredTimer = useRef(null)
  const statusRef = useRef('ok')
  const checking = useRef(false)
  const alive = useRef(true)
  statusRef.current = status
  useEffect(() => {
    onStatus?.(status)
  }, [status, onStatus])

  const clear = () => {
    clearTimeout(timer.current)
    timer.current = null
  }

  const check = useCallback(
    async ({ manual = false } = {}) => {
      if (checking.current) return
      checking.current = true
      if (manual) setBusy(true)
      let ok
      try {
        ok = await probe()
      } catch {
        ok = false
      }
      checking.current = false
      if (!alive.current) return
      setBusy(false)
      clear()
      if (ok) {
        attempt.current = 0
        if (statusRef.current === 'down') {
          setStatus('restored')
          window.dispatchEvent(new CustomEvent('gitsis:connection-restored'))
          clearTimeout(restoredTimer.current)
          restoredTimer.current = setTimeout(() => alive.current && setStatus('ok'), restoredMs)
        }
        return
      }
      clearTimeout(restoredTimer.current)
      setStatus('down')
      statusRef.current = 'down'
      timer.current = setTimeout(() => check(), backoffDelay(attempt.current, baseMs, maxMs))
      attempt.current += 1
    },
    [probe, baseMs, maxMs, restoredMs],
  )

  useEffect(() => {
    alive.current = true
    const id = http.interceptors.response.use(
      (res) => res,
      (err) => {
        // Tek hata yeter ama doğrulanır: çubuk yalnız sağlık ucu da yanıtsızsa açılır.
        if (isNetworkFailure(err) && statusRef.current === 'ok') check()
        return Promise.reject(err)
      },
    )
    const onOffline = () => {
      setStatus('down')
      statusRef.current = 'down'
      clear()
      timer.current = setTimeout(() => check(), baseMs)
    }
    const onOnline = () => check()
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) onOffline()
    return () => {
      alive.current = false
      http.interceptors.response.eject(id)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      clear()
      clearTimeout(restoredTimer.current)
    }
  }, [check, baseMs])

  if (status === 'ok') return null
  const down = status === 'down'
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="connection-banner"
      data-state={status}
      className={`flex min-h-7 shrink-0 items-center justify-center gap-3 px-3 py-1 text-xs font-semibold ${
        down ? 'bg-ui-warn-bg text-ui-warn' : 'bg-ui-ok-bg text-ui-ok'
      }`}
    >
      <span>{down ? t('conn.down') : t('conn.restored')}</span>
      {down && (
        <button
          type="button"
          onClick={() => check({ manual: true })}
          disabled={busy}
          aria-busy={busy}
          data-testid="connection-retry"
          className="ui-focus rounded border border-current px-2 py-0.5 text-xs font-semibold hover:bg-ui-surface/40 disabled:opacity-60"
        >
          {busy ? t('ux262.e.checking') : t('conn.retry')}
        </button>
      )}
    </div>
  )
}
