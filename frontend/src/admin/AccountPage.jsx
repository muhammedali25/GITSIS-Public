import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import { changeAdminPassword } from '../services/adminService.js'
import usePasswordPolicy from '../hooks/usePasswordPolicy.js'
import PasswordRules from '../components/common/PasswordRules.jsx'
import { minPasswordLength, passwordErrorText, policyViolation } from '../utils/passwordPolicy.js'

export default function AccountPage() {
  const { currentUser, logout } = useAuth()
  const { t } = useLang()
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  // Kurallar sunucudan (madde 45): uzunluk ve sınıf sayıları yönetici ayarına göre değişir.
  const policy = usePasswordPolicy(currentUser?.authProvider !== 'ldap')
  if (!isSystemAdmin(currentUser)) return <p>{t('admin.unauthorized')}</p>
  if (currentUser.authProvider === 'ldap')
    return <p className="card">{t('admin.account.directory')}</p>

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.newPassword !== form.confirmPassword) return setError(t('login.mismatch'))
    // Bcrypt accepts at most 72 UTF-8 bytes; count bytes, not just JS characters.
    const violation = policyViolation(form.newPassword, policy, currentUser)
    if (violation)
      return setError(
        violation.key === 'missing'
          ? t('s10.pw.err.missing', {
              list: violation.params.list.map((k) => t(`s10.pw.rule.${k}`)).join(', '),
            })
          : t(`s10.pw.err.${violation.key}`, violation.params),
      )
    if (
      [...form.newPassword].length < minPasswordLength(currentUser) ||
      new TextEncoder().encode(form.newPassword).length > 72 ||
      !/\S/u.test(form.newPassword)
    )
      return setError(t('admin.account.policy'))
    setSaving(true)
    try {
      await changeAdminPassword({
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      })
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
      setSuccess(true)
      logout()
    } catch (err) {
      setError(passwordErrorText(err, t, err.message))
    } finally {
      setSaving(false)
    }
  }

  if (success)
    return (
      <div className="card max-w-xl space-y-4">
        <p role="status">{t('admin.account.success')}</p>
      </div>
    )

  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4">
      <h2 className="text-lg font-bold">{t('admin.account.password')}</h2>
      <p className="text-sm text-slate-500">{t('admin.account.sessions')}</p>
      {error && (
        <p role="alert" className="text-sm text-rose-600">
          {error}
        </p>
      )}
      {['currentPassword', 'newPassword', 'confirmPassword'].map((key) => (
        <div key={key}>
          <label className="label" htmlFor={key}>
            {t(`admin.account.${key}`)}
          </label>
          <input
            id={key}
            type="password"
            className="input"
            required
            disabled={saving}
            autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'}
            value={form[key]}
            onChange={(event) => setForm({ ...form, [key]: event.target.value })}
          />
          {key === 'newPassword' && (
            <PasswordRules
              policy={policy}
              user={currentUser}
              fallbackMin={minPasswordLength(currentUser)}
              value={form.newPassword}
            />
          )}
        </div>
      ))}
      <button className="btn-primary" type="submit" disabled={saving}>
        {t(saving ? 'admin.account.saving' : 'admin.account.save')}
      </button>
    </form>
  )
}
