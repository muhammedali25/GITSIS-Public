// ============================================================================
//  ForcedPasswordChange.jsx — Tam ekran zorunlu parola değiştirme.
//  Giriş yanıtında `mustChangePassword: true` geldiğinde ya da herhangi bir
//  istek 403 PASSWORD_CHANGE_REQUIRED döndürdüğünde App.jsx bu ekranı gösterir.
//  Başarıda bayrak temizlenir ve uygulama kaldığı yerden devam eder; çıkış
//  her zaman kullanılabilir.
// ============================================================================
import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import Logo from '../components/common/Logo.jsx'
import {
  minPasswordLength,
  passwordErrorText,
  policyViolation,
  validateNewPassword,
} from '../utils/passwordPolicy.js'
import usePasswordPolicy from '../hooks/usePasswordPolicy.js'
import PasswordRules from '../components/common/PasswordRules.jsx'

export default function ForcedPasswordChange() {
  const { currentUser, changePassword, logout } = useAuth()
  const { t } = useLang()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const min = minPasswordLength(currentUser)
  const policy = usePasswordPolicy()

  const submit = async (e) => {
    e.preventDefault()
    const errKey = validateNewPassword({ currentPassword, newPassword, confirm }, currentUser)
    if (errKey) {
      setError(t(errKey, { n: min }))
      return
    }
    const v = policyViolation(newPassword, policy, currentUser)
    if (v) {
      setError(
        v.key === 'missing'
          ? t('s10.pw.err.missing', {
              list: v.params.list.map((k) => t(`s10.pw.rule.${k}`)).join(', '),
            })
          : t(`s10.pw.err.${v.key}`, v.params),
      )
      return
    }
    setError('')
    setBusy(true)
    try {
      await changePassword(currentPassword, newPassword)
    } catch (err) {
      setError(passwordErrorText(err, t, t('pwChange.err.failed')))
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex items-center justify-center">
            <Logo size={56} className="drop-shadow-lg" />
          </div>
          <h1
            data-testid="pw-change-title"
            className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white"
          >
            {t('pwChange.title')}
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('pwChange.intro')}</p>
        </div>

        <form onSubmit={submit} className="card space-y-4" data-testid="pw-change-form">
          {error && (
            <div
              role="alert"
              data-testid="pw-change-error"
              className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </div>
          )}
          <div>
            <label className="label" htmlFor="pw-current">
              {t('pwChange.current')}
            </label>
            <input
              id="pw-current"
              className="input"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoFocus
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="pw-new">
              {t('pwChange.new')}
            </label>
            <input
              id="pw-new"
              className="input"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <PasswordRules
              policy={policy}
              user={currentUser}
              fallbackMin={min}
              value={newPassword}
            />
          </div>
          <div>
            <label className="label" htmlFor="pw-confirm">
              {t('pwChange.confirm')}
            </label>
            <input
              id="pw-confirm"
              className="input"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="btn-primary w-full justify-center disabled:opacity-60"
          >
            {busy ? t('pwChange.saving') : t('pwChange.submit')}
          </button>
          <button
            type="button"
            onClick={logout}
            data-testid="pw-change-logout"
            className="btn-secondary w-full justify-center"
          >
            {t('pwChange.logout')}
          </button>
        </form>
      </div>
    </div>
  )
}
