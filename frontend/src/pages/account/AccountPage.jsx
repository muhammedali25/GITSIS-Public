import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  AccountPage.jsx — "Hesabım" (Y-2, 3.2.5): her kullanıcının kendi hesabı için sayfası.
//    Profil (ad, sistem rolü, sürüm) · Parola değiştirme (yerel hesap;
//    dizin hesabı için açıklama) · E-posta · Bildirim tercihleri bağlantısı · Oturumlar
//    ("tüm cihazlardan çıkış yap") · Projelerdeki rollerim.
//  Parola için POST /api/auth/change-password (diğer oturumları kapatır, bu cihaza yeni
//  token çifti verir); e-posta için PUT /api/me/notification-preferences { email }.
//  Zorunlu parola değişim ekranıyla aynı doğrulama (utils/passwordPolicy.js).
// ============================================================================
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { Button, Field, Input } from '../../components/ui/index.js'
import {
  getNotificationPreferences,
  putNotificationPreferences,
} from '../../services/notificationService.js'
import { APP_VERSION } from '../../utils/appVersion.js'
import { emitNotice } from '../../utils/notify.js'
import {
  minPasswordLength,
  passwordErrorText,
  policyViolation,
  validateNewPassword,
} from '../../utils/passwordPolicy.js'
import { formatDateTime } from '../../utils/format.js'
import usePasswordPolicy from '../../hooks/usePasswordPolicy.js'
import PasswordRules from '../../components/common/PasswordRules.jsx'
import { roleDisplayName } from '../../utils/roles.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useCoffeeDemoPreference } from '../../components/spec/useCoffeeDemoPreference.js'
import DensityControl from '../../components/shell/DensityControl.jsx'
import FontSizeControl from '../../components/shell/FontSizeControl.jsx'
import { emailChanged, emailSaveError, isLocalAccount } from '../../utils/emailChange.js'

function Card({ id, title, intro, children }) {
  return (
    <section
      aria-labelledby={`acc-${id}`}
      data-testid={`account-${id}`}
      className="rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <h2 id={`acc-${id}`} className="text-sm font-bold text-ui-text">
        {title}
      </h2>
      {intro && <p className="mt-1 text-[13px] text-ui-text-3">{intro}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function ProfileCard({ user, t }) {
  const rows = [
    [t('account.profile.name'), user.name],
    [t('account.profile.username'), user.username],
    [t('account.profile.role'), roleDisplayName(user.roleKey, user.role, t)],
    [
      t('account.profile.provider'),
      user.authProvider === 'local' || !user.authProvider
        ? t('account.provider.local')
        : t('account.provider.ldap'),
    ],
    [t('account.profile.version'), APP_VERSION],
  ]
  return (
    <Card id="profile" title={t('account.profile.title')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-ui-text-3">
              {k}
            </dt>
            <dd className="text-[13px] text-ui-text">{v || '—'}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

function PasswordCard({ user, changePassword, t }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const min = minPasswordLength(user)
  const policy = usePasswordPolicy(!(user.authProvider && user.authProvider !== 'local'))
  const directory = user.authProvider && user.authProvider !== 'local'

  if (directory)
    return (
      <Card id="password" title={t('account.pw.title')}>
        <p data-testid="account-pw-directory" className="text-[13px] text-ui-text-2">
          {t('account.pw.directory')}
        </p>
      </Card>
    )

  const submit = async (e) => {
    e.preventDefault()
    const key = validateNewPassword({ currentPassword: current, newPassword: next, confirm }, user)
    if (key) {
      setError(t(key, { n: min }))
      return
    }
    const v = policyViolation(next, policy, user)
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
      await changePassword(current, next)
      setCurrent('')
      setNext('')
      setConfirm('')
      emitNotice('account.pw.saved', 'success')
    } catch (err) {
      setError(passwordErrorText(err, t, t('pwChange.err.failed')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card id="password" title={t('account.pw.title')} intro={t('account.pw.intro')}>
      <form onSubmit={submit} className="max-w-sm space-y-3" data-testid="account-pw-form">
        {error && (
          <p
            role="alert"
            data-testid="account-pw-error"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
          >
            {error}
          </p>
        )}
        {user.passwordExpiresSoon && (
          <p
            role="status"
            data-testid="account-pw-expiring"
            className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
          >
            {t('s10.pw.expiresSoon', { when: formatDateTime(user.passwordExpiresAt) })}
          </p>
        )}
        <Field label={t('pwChange.current')}>
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            data-testid="account-pw-current"
          />
        </Field>
        <div>
          <Field label={t('pwChange.new')}>
            <Input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              data-testid="account-pw-new"
            />
          </Field>
          <PasswordRules policy={policy} user={user} fallbackMin={min} value={next} />
        </div>
        <Field label={t('pwChange.confirm')}>
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            data-testid="account-pw-confirm"
          />
        </Field>
        <Button type="submit" variant="primary" loading={busy} data-testid="account-pw-submit">
          {busy ? t('pwChange.saving') : t('account.pw.submit')}
        </Button>
      </form>
    </Card>
  )
}

// Görünüm (madde 29): tablo yoğunluğu ve yazı boyutu yan yana; ikisi de kullanıcı başına saklanır.
function CoffeeDemoSetting({ user, t }) {
  const { available, enabled, setEnabled } = useCoffeeDemoPreference(user)
  const [failed, setFailed] = useState(false)
  if (!available) return null
  return (
    <div className="border-t border-ui-line pt-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <label
            htmlFor="coffee-demo-switch"
            className="cursor-pointer text-[13px] font-semibold text-ui-text"
          >
            {t('account.coffeeDemo.title')}
          </label>
          <p id="coffee-demo-detail" className="mt-1 text-xs text-ui-text-3">
            {t('account.coffeeDemo.detail')}
          </p>
        </div>
        <button
          id="coffee-demo-switch"
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-describedby="coffee-demo-detail"
          onClick={() => setFailed(!setEnabled(!enabled))}
          className={`ui-focus flex h-6 w-11 shrink-0 items-center rounded-full border border-ui-line p-0.5 ${enabled ? 'bg-ui-accent' : 'bg-ui-surface-3'}`}
        >
          <span
            aria-hidden="true"
            className={`h-[18px] w-[18px] rounded-full shadow-sm motion-safe:transition-transform motion-safe:duration-200 ${enabled ? 'translate-x-5 bg-ui-bg' : 'bg-ui-text-2'}`}
          />
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-1 text-xs text-ui-err">
          {t('account.coffeeDemo.failed')}
        </p>
      )}
    </div>
  )
}

function AppearanceCard({ t, user }) {
  const [density, setDensity] = useUiPref('density')
  return (
    <Card
      id="appearance"
      title={t('account.appearance.title')}
      intro={t('account.appearance.intro')}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ui-text">{t('shell.density')}</span>
          <DensityControl value={density} onChange={setDensity} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-ui-text">{t('font.label')}</span>
          <FontSizeControl />
        </div>
        {import.meta.env.DEV && <CoffeeDemoSetting user={user} t={t} />}
      </div>
    </Card>
  )
}

function EmailCard({ t, user }) {
  const [state, setState] = useState({ loading: true, mailOk: true })
  const [email, setEmail] = useState('')
  const [saved, setSaved] = useState('')
  // A2-1: yerel hesapta adres değişirken mevcut parola istenir; değişmiyorsa sorulmaz.
  const [currentPassword, setCurrentPassword] = useState('')
  const needPw = isLocalAccount(user) && emailChanged(email, saved)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    getNotificationPreferences()
      .then((d) => {
        if (!alive) return
        setEmail(d.email || '')
        setSaved(d.email || '')
        setState({ loading: false, mailOk: d.emailChannelAvailable !== false })
      })
      .catch(
        (e) => alive && (setError(e?.message || ''), setState({ loading: false, mailOk: true })),
      )
    return () => {
      alive = false
    }
  }, [])
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await putNotificationPreferences({
        email: email.trim() || null,
        ...(needPw ? { currentPassword } : {}),
      })
      setSaved(email.trim())
      setCurrentPassword('')
      emitNotice('account.email.saved', 'success')
    } catch (err) {
      setError(emailSaveError(err, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card id="email" title={t('account.email.title')} intro={t('account.email.intro')}>
      <form onSubmit={save} noValidate className="max-w-sm space-y-3">
        {error && (
          <p role="alert" className="text-[13px] text-ui-err" data-testid="account-email-error">
            {error}
          </p>
        )}
        <Field label={t('account.email.label')}>
          <Input
            type="email"
            autoComplete="email"
            value={email}
            disabled={state.loading}
            onChange={(e) => setEmail(e.target.value)}
            data-testid="account-email-input"
          />
        </Field>
        {needPw && (
          <Field label={t('tur2.email.currentPassword')} help={t('tur2.email.pwHint')}>
            <Input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              data-testid="account-email-current-password"
            />
          </Field>
        )}
        {!state.loading && !state.mailOk && (
          <p className="text-xs text-ui-text-3" data-testid="account-mail-off">
            {t('account.email.mailOff')}
          </p>
        )}
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          disabled={state.loading || email.trim() === saved || (needPw && !currentPassword)}
          data-testid="account-email-save"
        >
          {t('account.email.save')}
        </Button>
      </form>
    </Card>
  )
}

export default function AccountPage({ onNavigate }) {
  const { currentUser, changePassword, logout } = useAuth()
  const { t } = useLang()
  const { projects, openProject } = useProject()
  const { ask, dialog } = useConfirm()

  const signOutAll = async () => {
    const ok = await ask({
      title: t('topbar.logoutAllTitle'),
      message: t('topbar.logoutAllConfirm'),
      confirmLabel: t('topbar.logoutAllAction'),
    })
    if (ok) logout({ allSessions: true })
  }
  if (!currentUser) return null
  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="account-page">
      <div className="gx-page-bar">
        <HeadingHelp title={t('account.title')} help={t('account.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('account.title')}</h1>
        </HeadingHelp>
      </div>
      <ProfileCard user={currentUser} t={t} />
      <PasswordCard user={currentUser} changePassword={changePassword} t={t} />
      <AppearanceCard t={t} user={currentUser} />
      <EmailCard t={t} user={currentUser} />
      <Card id="notifications" title={t('account.notif.title')} intro={t('account.notif.intro')}>
        <Button onClick={() => onNavigate?.('notifications')} data-testid="account-notif-open">
          {t('account.notif.open')}
        </Button>
      </Card>
      <Card id="sessions" title={t('account.sessions.title')} intro={t('account.sessions.intro')}>
        <Button variant="danger" onClick={signOutAll} data-testid="account-signout-all">
          {t('account.sessions.all')}
        </Button>
      </Card>
      <Card id="roles" title={t('account.roles.title')}>
        {(projects || []).length === 0 ? (
          <p className="text-[13px] text-ui-text-3">{t('account.roles.empty')}</p>
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[11px] font-semibold uppercase tracking-wide text-ui-text-3">
                <th className="py-1 pr-3">{t('account.roles.project')}</th>
                <th className="py-1 pr-3">{t('account.roles.role')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {projects.map((p) => (
                <tr key={p.id} data-testid="account-role-row">
                  <td className="py-1.5 pr-3 font-semibold text-ui-text">{p.name}</td>
                  <td className="py-1.5 pr-3 text-ui-text-2">
                    {roleDisplayName(p.myRoleKey, p.myRoleName, t) || '—'}
                  </td>
                  <td className="py-1.5 text-right">
                    <Button size="sm" onClick={() => openProject(p.id)}>
                      {t('account.roles.open')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {dialog}
    </div>
  )
}
