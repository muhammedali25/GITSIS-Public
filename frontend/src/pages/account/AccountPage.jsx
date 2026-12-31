import { SaveButton, useSaveReceipt } from '../../components/common/ButtonMotions.jsx'
// ============================================================================
//  AccountPage.jsx — "Hesabım" (Y-2, 3.2.5): her kullanıcının kendi hesabı için sayfası.
//    Profil (ad, roller, sürüm) · Parola değiştirme (yerel hesap;
//    dizin hesabı için açıklama) · E-posta · Bildirim tercihleri bağlantısı · Oturumlar
//    ("tüm cihazlardan çıkış yap") · Projelerdeki rollerim.
//  Parola için POST /api/auth/change-password (diğer oturumları kapatır, bu cihaza yeni
//  token çifti verir); e-posta için PUT /api/me/notification-preferences { email }.
//  Zorunlu parola değişim ekranıyla aynı doğrulama (utils/passwordPolicy.js).
// ============================================================================
import { useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import WorkspaceSettings from '../settings/WorkspaceSettings.jsx'
import { personalSections, accountDetails } from '../settings/personalSections.js'
import ToolbarIcon from '../../components/shell/ToolbarIcon.jsx'
import { ShortcutSearch } from '../../components/shell/ShortcutsHelp.jsx'
import { settingsTabs } from '../settings/settingsTabs.js'
import useExpertModules from '../../hooks/useExpertModules.js'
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
  violationText,
} from '../../utils/passwordPolicy.js'
import { formatDateTime } from '../../utils/format.js'
import usePasswordPolicy from '../../hooks/usePasswordPolicy.js'
import PasswordRules from '../../components/common/PasswordRules.jsx'
import PaletteControl from '../../components/common/PaletteControl.jsx'
import FormCard from '../../components/common/FormCard.jsx'
import { ReducedMotionControl } from '../../components/common/PaletteControl.jsx'
import { FORM_PAGE, ROW, ROWS } from '../../components/common/pageClasses.js'
import useRoleNames from '../../components/hazards/useRoleNames.js'
import { roleDisplayName, roleKeysOf } from '../../utils/roles.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { useCoffeeDemoPreference } from '../../components/spec/useCoffeeDemoPreference.js'
import DensityControl from '../../components/shell/DensityControl.jsx'
import FontSizeControl from '../../components/shell/FontSizeControl.jsx'
import { emailChanged, emailSaveError, isLocalAccount } from '../../utils/emailChange.js'

// Her kartın işi sağ kenarda biter; `action` tek düğmeli kartta başlığın karşısında durur.
const Card = ({ id, ...rest }) => (
  <FormCard id={`acc-${id}`} data-testid={`account-${id}`} {...rest} />
)

const LINED_ROWS = `border-t border-ui-line ${ROWS}`

function ProfileCard({ user, t }) {
  const { lang } = useLang()
  const demo = import.meta.env.VITE_GITSIS_DEMO === 'true'
  const username = user.username || user.id || '—'
  const parts = String(user.name || username)
    .trim()
    .split(/\s+/)
  const initials = (parts.length < 2 ? parts : [parts[0], parts.at(-1)])
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase(lang)

  const { roleName } = useRoleNames()
  const others = [...roleKeysOf(user), ...(user.carriedRoleKeys || [])].filter(
    (key) => key !== user.roleKey,
  )
  const roles = [roleDisplayName(user.roleKey, user.role, t), ...others.map(roleName)]
  const rows = [
    [t('account.profile.username'), username],
    [
      t('account.profile.provider'),
      demo
        ? lang === 'en'
          ? 'Demo account'
          : 'Örnek hesap'
        : user.authProvider === 'local' || !user.authProvider
          ? t('account.provider.local')
          : t('account.provider.ldap'),
    ],
    [t('account.profile.version'), APP_VERSION],
  ]
  return (
    <Card id="profile" title={t('account.nav')}>
      <div className="gx-identity">
        <span aria-hidden="true">{initials}</span>
        <div>
          <strong>{user.name || username}</strong>
          <p>{roles.filter(Boolean).join(', ')}</p>
        </div>
        <small>
          {demo
            ? lang === 'en'
              ? 'Demo session'
              : 'Deneme oturumu'
            : lang === 'en'
              ? 'Signed in'
              : 'Oturum açık'}
        </small>
      </div>
      <dl className={LINED_ROWS}>
        {rows.map(([k, v]) => (
          <div key={k} className={ROW}>
            <dt className="text-[13px] text-ui-text-2">{k}</dt>
            <dd className="min-w-0 break-words text-right text-[13px] font-semibold text-ui-text">
              {v || '—'}
            </dd>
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
      setError(violationText(v, t))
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
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-testid="account-pw-form">
        {error && (
          <p
            role="alert"
            data-testid="account-pw-error"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err sm:col-span-2"
          >
            {error}
          </p>
        )}
        {user.passwordExpiresSoon && (
          <p
            role="status"
            data-testid="account-pw-expiring"
            className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text sm:col-span-2"
          >
            {t('s10.pw.expiresSoon', { when: formatDateTime(user.passwordExpiresAt) })}
          </p>
        )}
        <Field label={t('pwChange.current')} className="sm:col-span-2">
          <Input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            data-testid="account-pw-current"
          />
        </Field>
        <Field label={t('pwChange.new')}>
          <Input
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            data-testid="account-pw-new"
          />
        </Field>
        {/* Yeni parola ile tekrarı yan yanadır; kurallar okuma sırasını bozmadan altlarına iner. */}
        <div className="-mt-2 sm:order-1 sm:-mt-1">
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
        <Button
          type="submit"
          variant="soft"
          loading={busy}
          className="self-end justify-self-end sm:order-1"
          data-testid="account-pw-submit"
        >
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
    <div className="pb-1.5 pt-3">
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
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

function AppearanceCard({ t, user, density, setDensity }) {
  const { lang } = useLang()
  return (
    <section data-testid="account-appearance" aria-labelledby="acc-appearance" className="gp-stack">
      <h2 id="acc-appearance" className="sr-only">
        {t('account.appearance.title')}
      </h2>
      <PaletteControl />
      <div className="gp-section" data-settings-glass="">
        <strong>{lang === 'en' ? 'Reading' : 'Okuma'}</strong>
        <div className={ROW}>
          <span className="text-[13px] font-semibold text-ui-text">
            {lang === 'en' ? 'Document and table density' : 'Doküman ve tablo yoğunluğu'}
          </span>
          <DensityControl value={density} onChange={setDensity} />
        </div>
        <div className={ROW} data-account-font="" tabIndex={-1}>
          <span className="text-[13px] font-semibold text-ui-text">{t('font.label')}</span>
          <FontSizeControl />
        </div>
        {import.meta.env.DEV && <CoffeeDemoSetting user={user} t={t} />}
      </div>
    </section>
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
  const receipt = useSaveReceipt()
  const busy = receipt.state === 'pending'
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
    if (state.loading || email.trim() === saved || (needPw && !currentPassword) || !receipt.begin())
      return
    setError('')
    try {
      await putNotificationPreferences({
        email: email.trim() || null,
        ...(needPw ? { currentPassword } : {}),
      })
      receipt.finish(true)
      setSaved(email.trim())
      setCurrentPassword('')
      emitNotice('account.email.saved', 'success')
    } catch (err) {
      receipt.finish(false)
      setError(emailSaveError(err, t))
    }
  }
  return (
    <Card id="email" title={t('account.email.title')} intro={t('account.email.intro')}>
      <form onSubmit={save} noValidate className="flex flex-wrap items-start justify-end gap-3">
        {error && (
          <p
            role="alert"
            className="basis-full text-[13px] text-ui-err"
            data-testid="account-email-error"
          >
            {error}
          </p>
        )}
        <Field label={t('account.email.label')} className="min-w-0 flex-1 basis-60">
          <Input
            type="email"
            autoComplete="email"
            value={email}
            disabled={state.loading || busy}
            onChange={(e) => {
              receipt.reset()
              setEmail(e.target.value)
            }}
            data-testid="account-email-input"
          />
        </Field>
        {needPw && (
          <Field
            label={t('tur2.email.currentPassword')}
            help={t('tur2.email.pwHint')}
            className="min-w-0 flex-1 basis-60"
          >
            <Input
              type="password"
              autoComplete="current-password"
              disabled={busy}
              value={currentPassword}
              onChange={(e) => {
                receipt.reset()
                setCurrentPassword(e.target.value)
              }}
              data-testid="account-email-current-password"
            />
          </Field>
        )}
        {/* Yeri baştan ayrılır: yanıt gelince alttaki kartlar kaymaz. */}
        <div className="order-1 min-h-4 basis-full text-xs text-ui-text-3">
          {!state.loading && !state.mailOk && (
            <p className="[text-wrap:balance]" data-testid="account-mail-off">
              {t('account.email.mailOff')}
            </p>
          )}
        </div>
        <SaveButton
          type="submit"
          variant="soft"
          state={receipt.state}
          disabled={state.loading || email.trim() === saved || (needPw && !currentPassword)}
          className="sm:mt-5"
          data-testid="account-email-save"
        >
          {t('account.email.save')}
        </SaveButton>
      </form>
    </Card>
  )
}

export default function AccountPage({ onNavigate, onSettingsDone }) {
  const { currentUser, changePassword, logout, can, isProjectLead } = useAuth()
  const { t } = useLang()
  const { projects, openProject, activeProject } = useProject()
  const [density, setDensity] = useUiPref('density')
  const { ask, dialog } = useConfirm()

  const { lang, setLang } = useLang()
  const [params, setParams] = useSearchParams()
  const items = [...personalSections(t), ...accountDetails(t)]
  const active = items.some(([key]) => key === params.get('section'))
    ? params.get('section')
    : 'appearance'
  const { map: modules, scoped } = useExpertModules(activeProject?.id)
  const tabs =
    activeProject && can ? settingsTabs({ isProjectLead, can, modules: scoped ? modules : {} }) : []
  const box = useRef(null)
  const signOutAll = async () => {
    const ok = await ask({
      title: t('topbar.logoutAllTitle'),
      message: t('topbar.logoutAllConfirm'),
      confirmLabel: t('topbar.logoutAllAction'),
    })
    if (ok) logout({ allSessions: true })
  }
  if (!currentUser) return null
  const select = (key, target) => {
    const next = new URLSearchParams(params)
    next.set('section', key)
    setParams(next, { replace: true })
    requestAnimationFrame(() =>
      box.current
        ?.querySelector(target || '[data-account-group="' + key + '"]')
        ?.focus({ preventScroll: !target }),
    )
  }
  const group = (key) => ({
    'data-account-group': key,
    hidden: key !== active,
    tabIndex: -1,
    'aria-label': items.find((item) => item[0] === key)[1],
    role: 'region',
  })
  return (
    <div className={FORM_PAGE + ' gp-account'} data-testid="account-page" ref={box} lang={lang}>
      <WorkspaceSettings
        onDone={onSettingsDone}
        tabs={tabs}
        personal
        active={active}
        onSelect={select}
        onNavigate={onNavigate}
      >
        <div {...group('profile')}>
          <ProfileCard user={currentUser} t={t} />
        </div>
        <div {...group('password')}>
          <PasswordCard user={currentUser} changePassword={changePassword} t={t} />
        </div>
        <div {...group('appearance')}>
          <AppearanceCard t={t} user={currentUser} density={density} setDensity={setDensity} />
        </div>
        <div {...group('accessibility')}>
          <Card id="language" title={lang === 'en' ? 'Language' : 'Dil'}>
            <div className={ROW}>
              <label htmlFor="account-language">
                {lang === 'en' ? 'Interface language' : 'Arayüz dili'}
              </label>
              <div className="gx-language-picker">
                <select
                  id="account-language"
                  className="ui-focus rounded-md border border-ui-field bg-ui-surface px-3 py-2"
                  value={lang}
                  onChange={(event) => setLang(event.target.value)}
                >
                  <option value="tr">Türkçe</option>
                  <option value="en">English</option>
                </select>
                <ToolbarIcon name="down" />
              </div>
            </div>
          </Card>
          <Card id="accessibility" title={lang === 'en' ? 'Accessibility' : 'Erişilebilirlik'}>
            <ReducedMotionControl />
            <div className={ROW}>
              <Button
                variant="soft"
                onClick={() => select('appearance', '[data-setting-target="motion"]')}
              >
                {lang === 'en' ? 'Motion preferences' : 'Hareket tercihleri'}
              </Button>
              <Button variant="soft" onClick={() => select('appearance', '[data-account-font]')}>
                {t('font.label')}
              </Button>
            </div>
          </Card>
        </div>
        <div {...group('shortcuts')}>{active === 'shortcuts' && <ShortcutSearch settings />}</div>
        <div {...group('email')}>
          <EmailCard t={t} user={currentUser} />
        </div>
        <div {...group('notifications')}>
          <Card
            id="notifications"
            title={t('account.notif.title')}
            intro={t('account.notif.intro')}
            action={
              <Button
                onClick={() => onNavigate?.('notifications', 'tab=prefs')}
                data-testid="account-notif-open"
              >
                {t('account.notif.open')}
              </Button>
            }
          />
        </div>
        <div {...group('sessions')}>
          <Card
            id="sessions"
            className="lg:col-span-2"
            title={t('account.sessions.title')}
            intro={t('account.sessions.intro')}
            action={
              <Button variant="danger" onClick={signOutAll} data-testid="account-signout-all">
                {t('account.sessions.all')}
              </Button>
            }
          />
        </div>
        <div {...group('roles')}>
          <Card id="roles" className="lg:col-span-2" title={t('account.roles.title')}>
            {(projects || []).length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('account.roles.empty')}</p>
            ) : (
              <table
                className="ml-density w-full table-fixed text-left text-[13px]"
                data-density={density}
              >
                <thead>
                  <tr className="text-xs font-semibold text-ui-text-3">
                    {/* Rol sütunu, üstteki sağ kartların yazısıyla aynı çizgide başlar. */}
                    <th className="w-1/2 py-1 pl-0 pr-4">{t('account.roles.project')}</th>
                    <th className="py-1 pl-0 pr-4 lg:pl-[calc(1.375rem+1px)]">
                      {t('account.roles.role')}
                    </th>
                    <th className="w-16 py-1" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line border-t border-ui-line">
                  {projects.map((p) => (
                    <tr key={p.id} data-testid="account-role-row">
                      <td className="py-2 pl-0 pr-4 font-semibold text-ui-text">{p.name}</td>
                      <td className="py-2 pl-0 pr-4 text-ui-text-2 lg:pl-[calc(1.375rem+1px)]">
                        {roleDisplayName(p.myRoleKey, p.myRoleName, t) || '—'}
                      </td>
                      <td className="py-2 pr-0 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="-mr-2.5"
                          onClick={() => openProject(p.id)}
                        >
                          {t('account.roles.open')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </WorkspaceSettings>
      {dialog}
    </div>
  )
}
