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
import { AdminNote } from '../admin/AdminParts.jsx'
import BrandName from '../components/common/BrandName.jsx'
import Logo from '../components/common/Logo.jsx'
import { Button, Input } from '../components/ui/index.js'
import {
  minPasswordLength,
  passwordErrorText,
  policyViolation,
  validateNewPassword,
  violationText,
} from '../utils/passwordPolicy.js'
import usePasswordPolicy from '../hooks/usePasswordPolicy.js'
import PasswordRules from '../components/common/PasswordRules.jsx'
import { emitNotice } from '../utils/notify.js'
import '../styles/motion-shell.css'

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
      setError(violationText(v, t))
      return
    }
    setError('')
    setBusy(true)
    try {
      await changePassword(currentPassword, newPassword)
      emitNotice('pwChange.done', 'success')
    } catch (err) {
      setError(passwordErrorText(err, t, t('pwChange.err.failed')))
      setBusy(false)
    }
  }

  return (
    <div className="gx-login flex min-h-screen items-center justify-center bg-slate-100 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-3">
          <Logo size={48} className="shrink-0" />
          <BrandName nameClassName="text-lg font-bold tracking-tight text-ui-text" />
        </div>

        <form
          onSubmit={submit}
          className="card ui-glass-float sx-login-in space-y-4 p-6 shadow-e3"
          data-testid="pw-change-form"
        >
          <div className="space-y-1">
            <h1 data-testid="pw-change-title" className="text-[15px] font-semibold text-ui-text">
              {t('pwChange.title')}
            </h1>
            <p className="text-[13px] text-ui-text-2">{t('pwChange.intro')}</p>
          </div>
          {error && (
            <AdminNote tone="err" inline role="alert" data-testid="pw-change-error">
              {error}
            </AdminNote>
          )}
          <PasswordField
            id="pw-current"
            label={t('pwChange.current')}
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
            autoFocus
          />
          <PasswordField
            id="pw-new"
            label={t('pwChange.new')}
            value={newPassword}
            onChange={setNewPassword}
          >
            <PasswordRules
              policy={policy}
              user={currentUser}
              fallbackMin={min}
              value={newPassword}
            />
          </PasswordField>
          <PasswordField
            id="pw-confirm"
            label={t('pwChange.confirm')}
            value={confirm}
            onChange={setConfirm}
          />
          <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
            {busy ? t('pwChange.saving') : t('pwChange.submit')}
          </Button>
          <Button
            variant="ghost"
            onClick={logout}
            data-testid="pw-change-logout"
            className="w-full"
          >
            {t('pwChange.logout')}
          </Button>
        </form>
      </div>
    </div>
  )
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = 'new-password',
  autoFocus,
  children,
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor={id}>
        {label}
      </label>
      <Input
        id={id}
        className="!h-10"
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoFocus={autoFocus}
        required
      />
      {children}
    </div>
  )
}
