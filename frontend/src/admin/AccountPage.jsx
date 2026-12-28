import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import { changeAdminPassword } from '../services/adminService.js'
import usePasswordPolicy from '../hooks/usePasswordPolicy.js'
import PasswordRules from '../components/common/PasswordRules.jsx'
import PaletteControl from '../components/common/PaletteControl.jsx'
import FormCard from '../components/common/FormCard.jsx'
import { Button, Input } from '../components/ui/index.js'
import { AdminNote } from './AdminParts.jsx'
import {
  MAX_PASSWORD_BYTES,
  minPasswordLength,
  passwordErrorText,
  policyViolation,
  violationText,
} from '../utils/passwordPolicy.js'

// İki kartın alanları aynı düşey çizgilerdedir.
const COLUMNS = 'grid gap-3 md:grid-cols-3'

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
  const appearance = (
    <section className="card p-4" data-testid="admin-account-appearance">
      <h2 className="sr-only">{t('account.appearance.title')}</h2>
      <div className={COLUMNS}>
        <PaletteControl />
      </div>
    </section>
  )
  if (currentUser.authProvider === 'ldap')
    return (
      <div className="space-y-3">
        {appearance}
        <AdminNote tone="info">{t('admin.account.directory')}</AdminNote>
      </div>
    )

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    if (form.newPassword !== form.confirmPassword) return setError(t('login.mismatch'))
    const violation = policyViolation(form.newPassword, policy, currentUser)
    if (violation) return setError(violationText(violation, t))
    if (
      [...form.newPassword].length < minPasswordLength(currentUser) ||
      !/\S/u.test(form.newPassword)
    )
      return setError(t('admin.account.policy'))
    // Bcrypt accepts at most 72 UTF-8 bytes; count bytes, not just JS characters.
    if (new TextEncoder().encode(form.newPassword).length > MAX_PASSWORD_BYTES)
      return setError(t('s10.pw.err.maxBytes'))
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
      <AdminNote tone="ok" role="status">
        {t('admin.account.success')}
      </AdminNote>
    )

  return (
    <div className="space-y-3">
      <form onSubmit={submit}>
        <FormCard id="admin-password-title" title={t('admin.account.password')}>
          <div className={COLUMNS}>
            {['currentPassword', 'newPassword', 'confirmPassword'].map((key) => (
              <div key={key}>
                <label htmlFor={key} className="mb-1 block text-xs font-semibold text-ui-text-2">
                  {t(`admin.account.${key}`)}
                </label>
                <Input
                  id={key}
                  type="password"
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
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-3">
            <div className="min-w-0 flex-1 basis-60 text-[13px] text-ui-text-2">
              {error ? (
                <AdminNote tone="err" inline role="alert">
                  {error}
                </AdminNote>
              ) : (
                t('admin.account.sessions')
              )}
            </div>
            <Button type="submit" variant="soft" disabled={saving}>
              {t(saving ? 'admin.account.saving' : 'admin.account.save')}
            </Button>
          </div>
        </FormCard>
      </form>
      {appearance}
    </div>
  )
}
