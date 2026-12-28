// ============================================================================
//  Login.jsx  —  Giriş ekranı.
//  Issue #97: TEK giriş yolu — kullanıcı adı + şifre. Passcode sekmesi ve
//  personnel dünyası KALDIRILDI. "Kayıt Ol" (Sign Up) da önceden kaldırılmıştı.
// ============================================================================
import { useId, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import BrandName from '../components/common/BrandName.jsx'
import Logo from '../components/common/Logo.jsx'
import { useCountdown, formatCountdown } from '../hooks/useCountdown.js'
import '../styles/motion-shell.css'
import { AdminNote } from '../admin/AdminParts.jsx'
import { Button, Input } from '../components/ui/index.js'
import { ForgotPassword, ResetWithToken, readResetToken } from '../admin/ForgotPassword.jsx'

// Kilit durumlari: 429 (cok fazla deneme) ve 423 (hesap kilitli).
export const LOCKOUT_STATUSES = [429, 423]
// Kullanici adinin var olup olmadigini ele vermemek icin TEK genel mesaj.
const GENERIC_AUTH_STATUSES = [400, 401, 403, 404]

// ---- Giriş formu ------------------------------------------------------------
function ManagerLogin({ onForgot, onAttempt }) {
  const { login } = useAuth()
  const { t } = useLang()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const lock = useCountdown()

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (lock.active) return
    onAttempt?.()
    setError('')
    setLoading(true)
    try {
      await login(username.trim(), password)
    } catch (err) {
      if (LOCKOUT_STATUSES.includes(err?.status)) {
        // Bekleme suresi bilinmiyorsa makul bir varsayilan (60 sn) kullanilir.
        lock.start(err.retryAfter || 60)
        setError('')
      } else if (err?.code === 'ACCOUNT_INACTIVE') {
        // K10: sunucu bu kodu yalniz DOGRU parolayla verir (hesap durumu parolayi
        // bilen kisiye zaten aciktir); yanlis parolali pasif hesap genel 401'dir.
        setError(t('err.ACCOUNT_INACTIVE'))
      } else if (GENERIC_AUTH_STATUSES.includes(err?.status)) {
        // Sunucu mesaji degil sabit genel mesaj: hesap varligi sizmaz.
        setError(t('login.invalidCredentials'))
      } else {
        setError(err?.message || t('login.invalidCredentials'))
      }
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {lock.active && (
        <AdminNote inline role="alert" data-testid="login-lockout">
          {t('login.lockout')}{' '}
          <span data-testid="login-lockout-timer" className="font-semibold tabular-nums">
            {formatCountdown(lock.remaining)}
          </span>
        </AdminNote>
      )}
      {error && !lock.active && <ErrorBox msg={error} />}
      <Field
        label={t('login.username')}
        type="text"
        value={username}
        onChange={setUsername}
        placeholder={t('login.ph.username')}
        autoComplete="username"
        autoFocus
      />
      <Field
        label={t('login.password')}
        type="password"
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
      />
      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={loading || lock.active}
        className="w-full tabular-nums"
      >
        {lock.active
          ? t('login.lockedButton', { time: formatCountdown(lock.remaining) })
          : loading
            ? t('login.signingIn')
            : t('login.signIn')}
      </Button>
      {onForgot && (
        <Button variant="ghost" onClick={onForgot} data-testid="login-forgot" className="w-full">
          {t('adp.forgot.link')}
        </Button>
      )}
    </form>
  )
}

// ---- Ortak yardımcı bileşenler ---------------------------------------------
function Field({ label, type, value, onChange, placeholder, autoComplete, autoFocus }) {
  const id = useId()
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        className="!h-10"
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required
      />
    </div>
  )
}

function ErrorBox({ msg }) {
  return (
    <AdminNote tone="err" inline>
      {msg}
    </AdminNote>
  )
}

function LangSwitch() {
  const { lang, setLang, t } = useLang()
  return (
    <div
      role="group"
      aria-label={t('lang.label')}
      className="gx-login-lang mb-4 flex rounded-lg bg-ui-surface-3/70 p-1"
    >
      {[
        { key: 'tr', label: t('lang.tr') },
        { key: 'en', label: t('lang.en') },
      ].map(({ key, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => setLang(key)}
          aria-pressed={lang === key}
          className={`ui-focus h-8 flex-1 rounded-md text-[13px] font-semibold transition-colors ${
            lang === key
              ? 'bg-ui-surface text-ui-text shadow-e1'
              : 'text-ui-text-2 hover:text-ui-text'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

// ---- Ana bileşen -----------------------------------------------------------
export default function Login() {
  const { t } = useLang()
  const { sessionExpired, sessionEndReason } = useAuth()
  // Yeni deneme başlayınca eski oturumun bildirimi kalkar, yalnız denemenin sonucu görünür.
  const [attempted, setAttempted] = useState(false)
  // Madde 38: "sifremi unuttum" (yonetici aracili) ve e-postadaki tek kullanimlik baglanti.
  const [view, setView] = useState(() => (readResetToken() ? 'token' : 'login'))

  return (
    <div className="gx-login flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-3">
          <Logo size={48} className="shrink-0" />
          <BrandName as="h1" nameClassName="text-lg font-bold tracking-tight text-ui-text" />
        </div>

        <div className="card ui-glass-float sx-login-in p-6 shadow-e3">
          <LangSwitch />
          {sessionExpired && !attempted && view === 'login' && (
            <div className="mb-4">
              <ErrorBox
                msg={t(
                  sessionEndReason === 'revoked'
                    ? 'login.sessionRevoked'
                    : sessionEndReason === 'idle'
                      ? 'login.sessionIdle'
                      : 'login.sessionExpired',
                )}
              />
            </div>
          )}
          {view === 'forgot' ? (
            <ForgotPassword onBack={() => setView('login')} />
          ) : view === 'token' ? (
            <ResetWithToken onDone={() => setView('login')} />
          ) : (
            <ManagerLogin onForgot={() => setView('forgot')} onAttempt={() => setAttempted(true)} />
          )}
        </div>
      </div>
    </div>
  )
}
