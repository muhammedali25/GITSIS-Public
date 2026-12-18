import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { isSystemAdmin } from '../utils/capabilities.js'
import useUnsavedGuard from '../hooks/useUnsavedGuard.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import {
  getLdapStatus,
  testLdapConnection,
  saveLdapSettings,
  resetLdapSettings,
} from '../services/adminService.js'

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
  defaultRole: 'developer',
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
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [dirty, setDirty] = useState(false)
  // 503 LDAP_SETTINGS_UNREADABLE: kayitli ayar cozulemiyor (anahtar/sifre bozuk).
  const [unreadable, setUnreadable] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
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
    } catch (err) {
      if (err?.code === 'LDAP_SETTINGS_UNREADABLE') setUnreadable(true)
      else setError(err.message)
    } finally {
      setBusy('')
    }
  }
  const textField = (key, options = {}) => (
    <div key={key}>
      <label className="label" htmlFor={`ldap-${key}`}>
        {t(`admin.ldap.${key}`)}
      </label>
      <input
        id={`ldap-${key}`}
        className="input"
        type="text"
        value={form[key]}
        onChange={(event) => edit(key, event.target.value)}
        {...options}
      />
    </div>
  )
  const rowsEditor = (key) => (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{t('admin.ldap.roleMap')}</h3>
      {form[key].map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] gap-2">
          <input
            className="input"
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
          <input
            className="input"
            aria-label={t('admin.ldap.groupRole') + ` ${index + 1}`}
            placeholder="developer"
            value={row.value}
            onChange={(event) =>
              edit(
                key,
                form[key].map((item, i) =>
                  i === index ? { ...item, value: event.target.value } : item,
                ),
              )
            }
          />
          <button
            type="button"
            className="btn-secondary"
            aria-label={t('admin.ldap.removeMapping') + ` ${key} ${index + 1}`}
            onClick={() =>
              edit(
                key,
                form[key].filter((_, i) => i !== index),
              )
            }
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="btn-secondary text-xs"
        onClick={() => edit(key, [...form[key], { group: '', value: '' }])}
      >
        {t('admin.ldap.addRole')}
      </button>
    </div>
  )
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{t('admin.ldap.configHint')}</p>
        <button
          type="button"
          className="btn-secondary shrink-0"
          disabled={Boolean(busy)}
          onClick={reload}
        >
          {t('admin.ldap.reload')}
        </button>
      </div>
      {unreadable && (
        <div
          role="alert"
          data-testid="ldap-unreadable"
          className="card space-y-3 border border-amber-300 text-amber-800 dark:text-amber-300"
        >
          <p className="font-semibold">{t('admin.ldap.unreadableTitle')}</p>
          <p className="text-sm">{t('admin.ldap.unreadableBody')}</p>
          <button
            type="button"
            className="btn-danger"
            data-testid="ldap-reset-open"
            onClick={() => setResetOpen(true)}
          >
            {t('admin.ldap.resetSettings')}
          </button>
        </div>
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
      {error && (
        <div role="alert" className="card flex items-center justify-between gap-3 text-rose-600">
          <span>{error}</span>
          {!status && (
            <button type="button" className="btn-secondary btn-sm" onClick={reload}>
              {t('app.retry')}
            </button>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="card text-emerald-600">
          {t(notice)}
        </p>
      )}
      {!status && !error && !unreadable && <p className="card">{t('admin.loading')}</p>}
      {status && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            run('save')
          }}
          className="space-y-4"
        >
          <fieldset disabled={Boolean(busy)} className="card space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold">{t('admin.ldap.connection')}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t(status.enabled ? 'admin.ldap.enabled' : 'admin.ldap.disabled')}
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => edit('enabled', event.target.checked)}
                />
                {t('admin.ldap.enable')}
              </label>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {textField('url', {
                placeholder: form.startTLS
                  ? 'ldap://ad.example.org:389'
                  : 'ldaps://ad.example.org:636',
                required: form.enabled,
              })}
              <div>
                <label className="label" htmlFor="ldap-transport">
                  {t('admin.ldap.transport')}
                </label>
                <select
                  id="ldap-transport"
                  className="input"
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
                </select>
              </div>
              {textField('baseDn', { placeholder: 'DC=example,DC=org', required: form.enabled })}
              {textField('bindDn', {
                placeholder: 'CN=gitsis-service,OU=Services,DC=example,DC=org',
                required: form.enabled,
                autoComplete: 'off',
              })}
              <div className="md:col-span-2">
                <label className="label" htmlFor="ldap-bindPassword">
                  {t('admin.ldap.bindPassword')}
                </label>
                <input
                  id="ldap-bindPassword"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={form.bindPassword}
                  required={form.enabled && !form.hasBindPassword}
                  placeholder={form.hasBindPassword ? t('admin.ldap.passwordSaved') : ''}
                  onChange={(event) => edit('bindPassword', event.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">{t('admin.ldap.passwordHint')}</p>
              </div>
              <div className="md:col-span-2">
                <label className="label" htmlFor="ldap-caPem">
                  {t('admin.ldap.caPem')}
                </label>
                <textarea
                  id="ldap-caPem"
                  className="input min-h-24 font-mono text-xs"
                  rows={3}
                  placeholder="-----BEGIN CERTIFICATE-----"
                  value={form.caPem}
                  onChange={(event) => edit('caPem', event.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">{t('admin.ldap.caHint')}</p>
              </div>
            </div>
          </fieldset>
          <details className="card">
            <summary className="cursor-pointer text-sm font-semibold">
              {t('admin.ldap.advanced')}
            </summary>
            <fieldset disabled={Boolean(busy)} className="mt-5 space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                {[
                  'usernameAttribute',
                  'idAttribute',
                  'nameAttribute',
                  'groupAttribute',
                  'defaultRole',
                ].map((key) => textField(key))}
                <div className="md:col-span-2">{textField('searchFilter')}</div>
                {textField('timeout', { type: 'number', min: 100, max: 30000, required: true })}
                {textField('connectTimeout', {
                  type: 'number',
                  min: 100,
                  max: 30000,
                  required: true,
                })}
                <div className="md:col-span-2">
                  {textField('localUsers', { placeholder: currentUser.username || 'admin' })}
                  <p className="mt-1 text-xs text-slate-500">{t('admin.ldap.recoveryHint')}</p>
                </div>
              </div>
              {rowsEditor('roleRows')}
            </fieldset>
          </details>
          <div className="card space-y-4">
            <p className="text-sm text-slate-500">{t('admin.ldap.testHint')}</p>
            <p className="text-xs text-slate-500">
              {t('admin.ldap.directoryUsers', { count: status.directoryUsers })}
            </p>
            {dirty && (
              <p className="text-sm font-semibold text-amber-600">{t('admin.ldap.unsaved')}</p>
            )}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="btn-secondary"
                disabled={Boolean(busy)}
                onClick={() => run('test')}
              >
                {t(busy === 'test' ? 'admin.ldap.testing' : 'admin.ldap.test')}
              </button>
              <button type="submit" className="btn-primary" disabled={Boolean(busy)}>
                {t(busy === 'save' ? 'admin.ldap.saving' : 'admin.ldap.save')}
              </button>
              {dirty && (
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    setForm(fromStatus(status))
                    setDirty(false)
                    setError('')
                    setNotice('')
                  }}
                >
                  {t('admin.ldap.reset')}
                </button>
              )}
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
