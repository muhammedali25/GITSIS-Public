import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import FormCard from '../components/common/FormCard.jsx'
import { IconChevron, IconTrash } from '../components/common/Icons.jsx'
import { FORM_GRID, TEXTAREA } from '../components/common/pageClasses.js'
import { Button, Input, Select } from '../components/ui/index.js'
import { AdminCheck, AdminFormBar, AdminLoading, AdminNote } from './AdminParts.jsx'
import AdminSlot from './AdminSlot.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import {
  getLdapStatus,
  testLdapConnection,
  saveLdapSettings,
  resetLdapSettings,
  listSystemRoles,
} from '../services/adminService.js'
import { roleDisplayName } from '../utils/roles.js'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'
import { useThemeTraits } from '../utils/themeTraits.js'

const LABEL = 'mb-1 block text-xs font-semibold text-ui-text-2'
const HINT = 'mt-1 text-xs text-ui-text-3'
const emptyForm = {
  enabled: false,
  url: '',
  baseDn: '',
  bindDn: '',
  bindPassword: '',
  hasBindPassword: false,
  startTLS: false,
  caPem: '',
  searchFilter: '(&(objectClass=user)(sAMAccountName={{username}}))',
  usernameAttribute: 'sAMAccountName',
  idAttribute: 'objectGUID',
  nameAttribute: 'displayName',
  groupAttribute: 'memberOf',
  defaultRole: 'reader',
  localUsers: '',
  timeout: 5000,
  connectTimeout: 5000,
  roleRows: [],
}
const fromStatus = (status) => ({
  ...emptyForm,
  ...(status.settings || {}),
  enabled: status.enabled,
  bindPassword: '',
  localUsers: (status.settings?.localUsers || []).join(', '),
  roleRows: Object.entries(status.settings?.roleMap || {}).map(([group, value]) => ({
    group,
    value,
  })),
})

export default function LdapAdminPage() {
  const { currentUser } = useAuth()
  const { t } = useLang()
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [roles, setRoles] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [dirty, setDirty] = useState(false)
  // 503 LDAP_SETTINGS_UNREADABLE: kayitli ayar cozulemiyor (anahtar/sifre bozuk).
  const [unreadable, setUnreadable] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [refreshed, fireRefreshed] = useOutcomeSignal()
  const { glyphs } = useThemeTraits()
  const isAdmin = isSystemAdmin(currentUser)
  // FE-09: kaydedilmemis LDAP ayarlari sekme degisiminde / sayfa kapanisinda uyarir.
  useUnsavedGuard({ open: isAdmin, dirty, onClose: () => {} })
  useEffect(() => {
    if (!isAdmin) return
    let active = true
    getLdapStatus().then(
      (value) => {
        if (active) {
          setStatus(value)
          setForm(fromStatus(value))
        }
      },
      (err) => {
        if (!active) return
        if (err?.code === 'LDAP_SETTINGS_UNREADABLE') setUnreadable(true)
        else setError(err.message)
      },
    )
    return () => {
      active = false
    }
  }, [isAdmin])
  // Rol listesi gelmezse kayıtlı roller seçimde kalır.
  useEffect(() => {
    if (!isAdmin) return
    let active = true
    listSystemRoles()
      .then((list) => active && Array.isArray(list) && setRoles(list))
      .catch(() => active && setError(t('member.rolesLoadError')))
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  if (!isAdmin) return <p>{t('admin.unauthorized')}</p>
  const accept = (value) => {
    setStatus(value)
    setForm(fromStatus(value))
    setDirty(false)
  }
  const edit = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setDirty(true)
    setNotice('')
    setError('')
  }
  const mapping = (rows) => {
    const result = {}
    const seen = new Set()
    for (const row of rows) {
      const group = row.group.trim()
      const value = String(row.value).trim()
      if (!group && !value) continue
      if (!group || !value) throw new Error(t('admin.ldap.mappingRequired'))
      if (seen.has(group.toLowerCase())) throw new Error(t('admin.ldap.duplicateMapping'))
      seen.add(group.toLowerCase())
      Object.defineProperty(result, group, {
        value,
        enumerable: true,
      })
    }
    return result
  }
  const payload = (forTest = false) => {
    if (
      (form.enabled || forTest) &&
      (!form.url.trim() ||
        !form.baseDn.trim() ||
        !form.bindDn.trim() ||
        (!form.bindPassword && !form.hasBindPassword))
    )
      throw new Error(t('admin.ldap.required'))
    const body = {
      version: status.version,
      enabled: form.enabled,
      startTLS: form.startTLS,
      roleMap: mapping(form.roleRows),
      localUsers: form.localUsers
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
      timeout: Number(form.timeout),
      connectTimeout: Number(form.connectTimeout),
    }
    for (const key of [
      'url',
      'baseDn',
      'bindDn',
      'caPem',
      'searchFilter',
      'usernameAttribute',
      'idAttribute',
      'nameAttribute',
      'groupAttribute',
      'defaultRole',
    ])
      body[key] = form[key].trim()
    if (form.bindPassword) body.bindPassword = form.bindPassword
    return body
  }
  const run = async (kind) => {
    setError('')
    setNotice('')
    try {
      const body = payload(kind === 'test')
      setBusy(kind)
      if (kind === 'test') {
        await testLdapConnection(body)
        setNotice('admin.ldap.success')
      } else {
        accept(await saveLdapSettings(body))
        setNotice('admin.ldap.saved')
      }
    } catch (err) {
      if (err?.code === 'LDAP_SETTINGS_UNREADABLE') setUnreadable(true)
      else setError(err.message)
    } finally {
      setBusy('')
    }
  }
  const reload = async () => {
    setBusy('reload')
    setError('')
    setNotice('')
    try {
      accept(await getLdapStatus())
      setUnreadable(false)
      fireRefreshed()
    } catch (err) {
      fireRefreshed(false)
      if (err?.code === 'LDAP_SETTINGS_UNREADABLE') setUnreadable(true)
      else setError(err.message)
    } finally {
      setBusy('')
    }
  }
  const textField = (key, options = {}) => (
    <div key={key}>
      <label className={LABEL} htmlFor={`ldap-${key}`}>
        {t(`admin.ldap.${key}`)}
      </label>
      <Input
        id={`ldap-${key}`}
        type="text"
        value={form[key]}
        onChange={(event) => edit(key, event.target.value)}
        {...options}
      />
    </div>
  )
  // Eski ya da kapalı rol yalnız kayıtlı değer olarak görünür.
  const roleSelect = (value, onChange, props, offered = () => true) => {
    const options = roles.filter((r) => r.isActive && !r.legacy && offered(r))
    const saved = value && !options.some((r) => r.key === value)
    const name = (key) => roleDisplayName(key, roles.find((r) => r.key === key)?.name, t)
    return (
      <Select value={value} onChange={(event) => onChange(event.target.value)} {...props}>
        {!value && <option value="">{t('member.pickRole')}</option>}
        {saved && <option value={value}>{name(value)}</option>}
        {options.map((r) => (
          <option key={r.key} value={r.key}>
            {name(r.key)}
          </option>
        ))}
      </Select>
    )
  }
  const isLegacy = (key) => Boolean(roles.find((r) => r.key === key)?.legacy)
  const rowsEditor = (key) => (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-ui-text-2">{t('admin.ldap.roleMap')}</h3>
      {form[key].map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] gap-2">
          <Input
            aria-label={t('admin.ldap.groupDn') + ` ${key} ${index + 1}`}
            placeholder="CN=Engineers,OU=Groups,DC=example,DC=org"
            value={row.group}
            onChange={(event) =>
              edit(
                key,
                form[key].map((item, i) =>
                  i === index ? { ...item, group: event.target.value } : item,
                ),
              )
            }
          />
          {roleSelect(
            row.value,
            (value) =>
              edit(
                key,
                form[key].map((item, i) => (i === index ? { ...item, value } : item)),
              ),
            { 'aria-label': t('admin.ldap.groupRole') + ` ${index + 1}` },
          )}
          <button
            type="button"
            data-icon-only=""
            className="btn-ghost"
            aria-label={t('admin.ldap.removeMapping') + ` ${key} ${index + 1}`}
            onClick={() =>
              edit(
                key,
                form[key].filter((_, i) => i !== index),
              )
            }
          >
            <IconTrash size={16} />
          </button>
        </div>
      ))}
      <Button onClick={() => edit(key, [...form[key], { group: '', value: '' }])}>
        {t('admin.ldap.addRole')}
      </Button>
    </div>
  )
  return (
    <div className="space-y-3">
      <AdminSlot name="action">
        <Button data-icon-only="" disabled={Boolean(busy)} onClick={reload}>
          {glyphs && <OutcomeIcon an="yenile" signal={refreshed} size={17} />}
          {t('admin.ldap.reload')}
        </Button>
      </AdminSlot>
      {unreadable && (
        <AdminNote
          role="alert"
          data-testid="ldap-unreadable"
          className="py-3"
          action={
            <Button data-testid="ldap-reset-open" onClick={() => setResetOpen(true)}>
              {t('admin.ldap.resetSettings')}
            </Button>
          }
        >
          <span className="block font-semibold">{t('admin.ldap.unreadableTitle')}</span>
          <span className="mt-1 block text-ui-text-2">{t('admin.ldap.unreadableBody')}</span>
        </AdminNote>
      )}
      <ReasonModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title={t('admin.ldap.resetTitle')}
        warning={t('admin.ldap.resetWarning')}
        hint={t('admin.ldap.resetHint')}
        confirmLabel={t('admin.ldap.resetConfirm')}
        onConfirm={async (reason) => {
          await resetLdapSettings(reason)
          setResetOpen(false)
          setUnreadable(false)
          setStatus(null)
          setError('')
          setNotice('admin.ldap.resetDone')
          try {
            accept(await getLdapStatus())
          } catch (err) {
            if (err?.code === 'LDAP_SETTINGS_UNREADABLE') setUnreadable(true)
            else setError(err.message)
          }
        }}
      />
      {!status && error && (
        <AdminNote
          tone="err"
          role="alert"
          action={
            <Button size="sm" onClick={reload}>
              {t('app.retry')}
            </Button>
          }
        >
          {error}
        </AdminNote>
      )}
      {!status && notice && (
        <AdminNote tone="ok" role="status">
          {t(notice)}
        </AdminNote>
      )}
      {!status && !error && !unreadable && <AdminLoading />}
      {status && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            run('save')
          }}
          className="space-y-3"
        >
          <fieldset disabled={Boolean(busy)} className={FORM_GRID}>
            <FormCard
              id="ldap-connection-title"
              title={t('admin.ldap.connection')}
              intro={t(status.enabled ? 'admin.ldap.enabled' : 'admin.ldap.disabled')}
            >
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
                {textField('url', {
                  placeholder: form.startTLS
                    ? 'ldap://ad.example.org:389'
                    : 'ldaps://ad.example.org:636',
                  required: form.enabled,
                })}
                <div>
                  <label className={LABEL} htmlFor="ldap-transport">
                    {t('admin.ldap.transport')}
                  </label>
                  <Select
                    id="ldap-transport"
                    value={form.startTLS ? 'starttls' : 'ldaps'}
                    onChange={(event) => {
                      const startTLS = event.target.value === 'starttls'
                      edit('startTLS', startTLS)
                      edit(
                        'url',
                        form.url.replace(/^ldaps?:\/\//i, startTLS ? 'ldap://' : 'ldaps://'),
                      )
                    }}
                  >
                    <option value="ldaps">LDAPS (636)</option>
                    <option value="starttls">StartTLS (389)</option>
                  </Select>
                </div>
              </div>
              <div className="flex flex-1 flex-col">
                <label className={LABEL} htmlFor="ldap-caPem">
                  {t('admin.ldap.caPem')}
                </label>
                <textarea
                  id="ldap-caPem"
                  className={`${TEXTAREA} min-h-20 flex-1 resize-none`}
                  rows={3}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  value={form.caPem}
                  onChange={(event) => edit('caPem', event.target.value)}
                />
                <p className={HINT}>{t('admin.ldap.caHint')}</p>
              </div>
            </FormCard>
            <FormCard
              id="ldap-service-title"
              title={t('admin.ldap.service')}
              intro={t('admin.ldap.directoryUsers', { count: status.directoryUsers })}
            >
              {textField('baseDn', { placeholder: 'DC=example,DC=org', required: form.enabled })}
              {textField('bindDn', {
                placeholder: 'CN=gitsis-service,OU=Services,DC=example,DC=org',
                required: form.enabled,
                autoComplete: 'off',
              })}
              <div>
                <label className={LABEL} htmlFor="ldap-bindPassword">
                  {t('admin.ldap.bindPassword')}
                </label>
                <Input
                  id="ldap-bindPassword"
                  type="password"
                  autoComplete="new-password"
                  value={form.bindPassword}
                  required={form.enabled && !form.hasBindPassword}
                  placeholder={form.hasBindPassword ? t('admin.ldap.passwordSaved') : ''}
                  onChange={(event) => edit('bindPassword', event.target.value)}
                />
                <p className={HINT}>{t('admin.ldap.passwordHint')}</p>
              </div>
            </FormCard>
          </fieldset>
          <details className="card group">
            <summary className="ui-focus flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-4 text-sm font-bold text-ui-text [&::-webkit-details-marker]:hidden">
              {t('admin.ldap.advanced')}
              <span className="ml-auto text-ui-text-3 group-open:rotate-90">
                <IconChevron size={16} />
              </span>
            </summary>
            <fieldset disabled={Boolean(busy)} className="space-y-3 px-4 pb-4 pt-1">
              <div className="grid gap-3 md:grid-cols-2">
                {textField('usernameAttribute')}
                {textField('idAttribute')}
                {textField('nameAttribute')}
                {textField('groupAttribute')}
                {textField('timeout', { type: 'number', min: 100, max: 30000, required: true })}
                {textField('connectTimeout', {
                  type: 'number',
                  min: 100,
                  max: 30000,
                  required: true,
                })}
                {textField('searchFilter')}
                <div>
                  <label className={LABEL} htmlFor="ldap-defaultRole">
                    {t('admin.ldap.defaultRole')}
                  </label>
                  {roleSelect(
                    form.defaultRole,
                    (value) => edit('defaultRole', value),
                    {
                      id: 'ldap-defaultRole',
                      'aria-describedby': isLegacy(form.defaultRole)
                        ? 'ldap-defaultRole-note'
                        : undefined,
                    },
                    // Dizindeki herkese yönetim rolü vermek önerilmez.
                    (r) => !['admin', 'yonetici'].includes(r.key),
                  )}
                  {isLegacy(form.defaultRole) && (
                    <p id="ldap-defaultRole-note" className={HINT}>
                      {t('ldap.legacyRole')}
                    </p>
                  )}
                </div>
                <div className="md:col-span-2">
                  {textField('localUsers', { placeholder: currentUser.username || 'admin' })}
                  <p className={HINT}>{t('admin.ldap.recoveryHint')}</p>
                </div>
              </div>
              {rowsEditor('roleRows')}
            </fieldset>
          </details>
          <AdminFormBar
            status={
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                <AdminCheck
                  disabled={Boolean(busy)}
                  checked={form.enabled}
                  onChange={(event) => edit('enabled', event.target.checked)}
                >
                  {t('admin.ldap.enable')}
                </AdminCheck>
                {error ? (
                  <AdminNote tone="err" inline role="alert">
                    {error}
                  </AdminNote>
                ) : notice ? (
                  <AdminNote tone="ok" inline role="status">
                    {t(notice)}
                  </AdminNote>
                ) : (
                  dirty && <AdminNote inline>{t('admin.ldap.unsaved')}</AdminNote>
                )}
              </div>
            }
          >
            {dirty && (
              <Button
                variant="ghost"
                disabled={Boolean(busy)}
                onClick={() => {
                  setForm(fromStatus(status))
                  setDirty(false)
                  setError('')
                  setNotice('')
                }}
              >
                {t('admin.ldap.reset')}
              </Button>
            )}
            <Button disabled={Boolean(busy)} onClick={() => run('test')}>
              {t(busy === 'test' ? 'admin.ldap.testing' : 'admin.ldap.test')}
            </Button>
            <Button type="submit" variant="soft" disabled={Boolean(busy)}>
              {t(busy === 'save' ? 'admin.ldap.saving' : 'admin.ldap.save')}
            </Button>
          </AdminFormBar>
        </form>
      )}
    </div>
  )
}
