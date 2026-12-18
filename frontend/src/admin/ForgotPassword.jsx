// ============================================================================
//  ForgotPassword.jsx — Madde 38: giriş ekranında "Şifremi unuttum".
//  • İstek formu: yalnız kullanıcı adı. Yanıt HER ZAMAN aynıdır (hesap var/yok,
//    kurumsal hesap, hız sınırı — hiçbiri belli edilmez); ağ hatası dışında sunucu
//    metni gösterilmez, sabit çeviri gösterilir.
//  • Bağlantı formu: e-postadaki `#reset-token=…` parçasıyla açılır; belirteç URL'den
//    hemen silinir (geçmişte / ekran görüntüsünde kalmasın).
// ============================================================================
import { useId, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { requestPasswordReset, completePasswordReset, plusErrorText } from './adminPlusService.js'
import '../styles/admin-plus.css'

const TOKEN_RE = /^#reset-token=([A-Za-z0-9_-]{40,64})$/

/** Adres çubuğundaki sıfırlama belirtecini okur (yoksa null). */
export function readResetToken() {
  if (typeof window === 'undefined') return null
  const m = TOKEN_RE.exec(window.location.hash || '')
  return m ? m[1] : null
}

function clearHash() {
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  } catch {
    window.location.hash = ''
  }
}

function Input({ label, ...rest }) {
  const id = useId()
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="input" required {...rest} />
    </div>
  )
}

function Note({ tone = 'info', children, ...rest }) {
  return (
    <div className={`ap-note ap-note--${tone}`} {...rest}>
      {children}
    </div>
  )
}

export function ForgotPassword({ onBack }) {
  const { t } = useLang()
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!username.trim()) return
    setBusy(true)
    setError('')
    try {
      await requestPasswordReset(username.trim())
      setSent(true)
    } catch (err) {
      // Yalnız erişim sorunu: hesapla ilgili hiçbir şey söylenmez.
      setError(err?.status ? t('adp.forgot.sent') : t('adp.forgot.network'))
      if (err?.status) setSent(true)
    } finally {
      setBusy(false)
    }
  }

  if (sent)
    return (
      <div className="space-y-4" data-testid="forgot-sent">
        <Note role="status">{t('adp.forgot.sent')}</Note>
        <button type="button" className="btn-secondary w-full justify-center" onClick={onBack}>
          {t('adp.forgot.back')}
        </button>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="forgot-form">
      <h2 className="text-base font-bold text-ui-text">{t('adp.forgot.title')}</h2>
      <p className="text-sm text-ui-text-3">{t('adp.forgot.intro')}</p>
      {error && (
        <Note tone="error" role="alert">
          {error}
        </Note>
      )}
      <Input
        label={t('login.username')}
        type="text"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoComplete="username"
        maxLength={128}
        autoFocus
      />
      <button
        type="submit"
        disabled={busy}
        className="btn-primary w-full justify-center disabled:opacity-60"
      >
        {busy ? t('adp.forgot.sending') : t('adp.forgot.submit')}
      </button>
      <button type="button" className="ap-link w-full text-center text-sm" onClick={onBack}>
        {t('adp.forgot.back')}
      </button>
    </form>
  )
}

export function ResetWithToken({ onDone }) {
  const { t } = useLang()
  // Belirteç bir kez okunur, adres çubuğundan hemen silinir.
  const token = useRef(null)
  if (token.current === null) {
    token.current = readResetToken() || ''
    if (token.current) clearHash()
  }
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (pw !== pw2) return setError(t('adp.reset.mismatch'))
    setBusy(true)
    setError('')
    try {
      await completePasswordReset(token.current, pw)
      setDone(true)
    } catch (err) {
      setError(plusErrorText(err, t, t('adp.reset.failed')))
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <div className="space-y-4" data-testid="reset-done">
        <Note tone="ok" role="status">
          {t('adp.reset.done')}
        </Note>
        <button type="button" className="btn-primary w-full justify-center" onClick={onDone}>
          {t('adp.reset.toLogin')}
        </button>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="reset-form">
      <h2 className="text-base font-bold text-ui-text">{t('adp.reset.title')}</h2>
      <p className="text-sm text-ui-text-3">{t('adp.reset.intro')}</p>
      {error && (
        <Note tone="error" role="alert">
          {error}
        </Note>
      )}
      <Input
        label={t('adp.reset.new')}
        type="password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        autoComplete="new-password"
        autoFocus
      />
      <Input
        label={t('adp.reset.repeat')}
        type="password"
        value={pw2}
        onChange={(e) => setPw2(e.target.value)}
        autoComplete="new-password"
      />
      <button
        type="submit"
        disabled={busy}
        className="btn-primary w-full justify-center disabled:opacity-60"
      >
        {busy ? t('adp.reset.saving') : t('adp.reset.submit')}
      </button>
      <button type="button" className="ap-link w-full text-center text-sm" onClick={onDone}>
        {t('adp.forgot.back')}
      </button>
    </form>
  )
}
