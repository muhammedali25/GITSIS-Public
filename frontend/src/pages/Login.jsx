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
import { ForgotPassword, ResetWithToken, readResetToken } from '../admin/ForgotPassword.jsx'

// Kilit durumlari: 429 (cok fazla deneme) ve 423 (hesap kilitli).
export const LOCKOUT_STATUSES = [429, 423]
// Kullanici adinin var olup olmadigini ele vermemek icin TEK genel mesaj.
const GENERIC_AUTH_STATUSES = [400, 401, 403, 404]

// ---- Giriş formu ------------------------------------------------------------
function ManagerLogin({ onForgot }) {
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
        <div
          role="alert"
          data-testid="login-lockout"
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          {t('login.lockout')}{' '}
          <span data-testid="login-lockout-timer" className="font-bold tabular-nums">
            {formatCountdown(lock.remaining)}
          </span>
        </div>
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
        placeholder="••••••••"
        autoComplete="current-password"
      />
      <button
        type="submit"
        disabled={loading || lock.active}
        className="btn-primary w-full justify-center disabled:opacity-60"
      >
        {lock.active
          ? t('login.lockedButton', { time: formatCountdown(lock.remaining) })
          : loading
            ? t('login.signingIn')
            : t('login.signIn')}
      </button>
      {onForgot && (
        <button
          type="button"
          onClick={onForgot}
          data-testid="login-forgot"
          className="ap-link w-full text-center text-sm"
        >
          {t('adp.forgot.link')}
        </button>
      )}
    </form>
  )
}

// ---- Ortak yardımcı bileşenler ---------------------------------------------
function Field({ label, type, value, onChange, placeholder, autoComplete, autoFocus }) {
  const id = useId()
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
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
    <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
      {msg}
    </div>
  )
}

function LangSwitch() {
  const { lang, setLang, t } = useLang()
  return (
    <div className="mb-5">
      <div className="mb-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-ui-text-3">
        {t('lang.label')}
      </div>
      <div className="flex rounded-lg bg-ui-surface-3/70 p-1">
        {[
          { key: 'tr', label: t('lang.tr') },
          { key: 'en', label: t('lang.en') },
        ].map(({ key, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => setLang(key)}
            className={`flex-1 rounded-md py-1.5 text-sm font-semibold transition-all ${
              lang === key
                ? 'bg-ui-surface text-ui-text shadow-e1'
                : 'text-ui-text-3 hover:text-ui-text'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---- Ana bileşen -----------------------------------------------------------
export default function Login() {
  const { t } = useLang()
  const { sessionExpired, sessionEndReason } = useAuth()
  // Madde 38: "sifremi unuttum" (yonetici aracili) ve e-postadaki tek kullanimlik baglanti.
  const [view, setView] = useState(() => (readResetToken() ? 'token' : 'login'))

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex items-center justify-center">
            <Logo size={64} className="drop-shadow-lg" />
          </div>
          <BrandName as="h1" nameClassName="text-xl font-extrabold tracking-tight text-ui-text" />
        </div>

        <div className="card ui-glass-float sx-login-in p-6 shadow-e3">
          <LangSwitch />
          {sessionExpired && view === 'login' && (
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
            <ManagerLogin onForgot={() => setView('forgot')} />
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-ui-text-3">{t('login.footer')}</p>
      </div>
    </div>
  )
}
