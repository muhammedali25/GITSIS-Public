// ============================================================================
//  SmtpAdminPage.jsx — Yönetici konsolu: iç ağ SMTP sunucusu (e-posta bildirimi). E-posta
//  İSTEĞE BAĞLIDIR ve varsayılan KAPALIDIR; yalnız burada yapılandırılan iç sunucuya gider ve
//  öğe başlığı/metni içermez (yalnız kod ve bağlantı). Parola YAZMA-ONLYdir: sunucu onu hiç
//  geri vermez, burada da gösterilmez (boş bırakmak kayıtlı parolayı korur). Sunucu, bağlantı
//  noktası, güvenlik kipi, kullanıcı ya da CA değişirse parola yeniden girilmelidir.
//  Uçlar: GET/PUT/DELETE /api/admin/smtp, POST /api/admin/smtp/test, GET /api/admin/mail-outbox.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Button, Field, Input, Select } from '../components/ui/index.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import MailOutboxTable from './MailOutboxTable.jsx'
import {
  deleteSmtpSettings,
  getSmtpSettings,
  putSmtpSettings,
  sendSmtpTest,
} from '../services/notificationService.js'

const SECURITY = ['starttls', 'tls', 'none']
const CONN_FIELDS = ['host', 'port', 'security', 'username', 'caPem']

const toForm = (s) => ({
  enabled: Boolean(s.enabled),
  host: s.host || '',
  port: s.port ?? 587,
  security: s.security || 'starttls',
  username: s.username || '',
  password: '',
  from: s.from || '',
  heloName: s.heloName || '',
  caPem: s.caPem || '',
  rejectUnauthorized: s.rejectUnauthorized !== false,
  allowInsecureAuth: Boolean(s.allowInsecureAuth),
  timeoutMs: s.timeoutMs ?? '',
})

/** PUT gövdesi (saf; testle korunur): parola yalnız yazıldıysa gönderilir. */
export function buildSmtpBody(form, version) {
  const body = {
    version,
    enabled: form.enabled,
    host: form.host.trim(),
    port: Number(form.port),
    security: form.security,
    username: form.username.trim(),
    from: form.from.trim(),
    heloName: form.heloName.trim(),
    caPem: form.caPem,
    rejectUnauthorized: form.rejectUnauthorized,
    allowInsecureAuth: form.allowInsecureAuth,
  }
  if (form.timeoutMs !== '' && form.timeoutMs != null) body.timeoutMs = Number(form.timeoutMs)
  if (form.password) body.password = form.password
  return body
}

export default function SmtpAdminPage() {
  const { t } = useLang()
  const [st, setSt] = useState({ loading: true, data: null, error: null })
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [testTo, setTestTo] = useState('')
  const [resetOpen, setResetOpen] = useState(false)
  // Giden kutusu tablosu: null = kapalı, '' = tümü, aksi halde durum süzgeci.
  const [outboxView, setOutboxView] = useState(null)

  const load = useCallback(async () => {
    try {
      const d = await getSmtpSettings()
      setSt({ loading: false, data: d, error: null })
      setForm(toForm(d.settings || {}))
    } catch (error) {
      setSt({ loading: false, data: null, error })
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (st.loading)
    return (
      <div className="card text-sm text-slate-500" role="status">
        {t('admin.loading')}
      </div>
    )
  if (st.error)
    return (
      <p role="alert" className="card text-sm text-rose-600">
        {st.error.message}
      </p>
    )
  const { data } = st
  const s = data.settings || {}
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const connChanged = CONN_FIELDS.some((k) => String(form[k] ?? '') !== String(toForm(s)[k] ?? ''))
  const needPassword = s.hasPassword && connChanged && !form.password && form.username.trim() !== ''

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const res = await putSmtpSettings(buildSmtpBody(form, data.version))
      // PUT yanıtında giden kutusu sayıları yok: önceki değer korunur.
      setSt((prev) => ({
        loading: false,
        data: { ...res, outbox: res?.outbox ?? prev.data?.outbox },
        error: null,
      }))
      setForm(toForm(res.settings || {}))
      setMsg({ kind: 'ok', text: t('review.smtp.saved') })
    } catch (err) {
      setMsg({
        kind: 'err',
        text:
          err.code === 'SMTP_CONFIG'
            ? `${t('review.smtp.configError')} ${err.message}`
            : err.message,
      })
    } finally {
      setBusy(false)
    }
  }
  const test = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await sendSmtpTest({ ...(testTo.trim() ? { to: testTo.trim() } : {}) })
      setMsg({ kind: 'ok', text: t('review.smtp.testOk', { to: res.to }) })
    } catch (err) {
      setMsg({ kind: 'err', text: `${err.code ? `${err.code}: ` : ''}${err.message}` })
    } finally {
      setBusy(false)
    }
  }
  const out = data.outbox || {}

  return (
    <div className="max-w-3xl space-y-4" data-testid="smtp-page">
      <div className="card space-y-1.5 p-5 text-sm text-slate-600 dark:text-slate-300">
        <p data-testid="smtp-explain">{t('review.smtp.explain')}</p>
        <p className="text-xs text-slate-500">
          {t('review.smtp.source', { src: t(`review.smtp.source.${data.source || 'settings'}`) })} ·{' '}
          {data.enabled ? t('review.smtp.on') : t('review.smtp.off')}
        </p>
        <p className="text-xs text-slate-500" data-testid="smtp-outbox">
          {t('eke.outbox.label')}{' '}
          {['pending', 'sent', 'dead'].map((k, i) => (
            <span key={k}>
              {i > 0 && ' · '}
              <button
                type="button"
                className="font-semibold text-brand-700 underline hover:no-underline dark:text-brand-300"
                aria-label={t('eke.outbox.open', { status: t(`eke.outbox.s.${k}`) })}
                aria-expanded={outboxView === k}
                onClick={() => setOutboxView(outboxView === k ? null : k)}
                data-testid={`outbox-count-${k}`}
              >
                {out[k] || 0}
              </button>{' '}
              {t(`eke.outbox.s.${k}`).toLocaleLowerCase('tr-TR')}
            </span>
          ))}
        </p>
        {outboxView !== null && (
          <MailOutboxTable status={outboxView} onStatusChange={setOutboxView} />
        )}
      </div>
      <form onSubmit={save} className="card space-y-3 p-5" data-testid="smtp-form">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => set('enabled', e.target.checked)}
            data-testid="smtp-enabled"
          />
          {t('review.smtp.enabled')}
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('review.smtp.host')} className="sm:col-span-2">
            <Input
              value={form.host}
              onChange={(e) => set('host', e.target.value)}
              placeholder="mail.example.invalid"
              data-testid="smtp-host"
            />
          </Field>
          <Field label={t('review.smtp.port')}>
            <Input
              type="number"
              value={form.port}
              onChange={(e) => set('port', e.target.value)}
              data-testid="smtp-port"
            />
          </Field>
          <Field label={t('review.smtp.security')}>
            <Select
              value={form.security}
              onChange={(e) => set('security', e.target.value)}
              data-testid="smtp-security"
            >
              {SECURITY.map((x) => (
                <option key={x} value={x}>
                  {t(`review.smtp.security.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('review.smtp.username')}>
            <Input
              value={form.username}
              onChange={(e) => set('username', e.target.value)}
              autoComplete="off"
              data-testid="smtp-username"
            />
          </Field>
          <Field
            label={t('review.smtp.password')}
            help={s.hasPassword ? t('review.smtp.passwordSaved') : t('review.smtp.passwordNone')}
          >
            <Input
              type="password"
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
              autoComplete="new-password"
              placeholder={s.hasPassword ? '••••••••' : ''}
              data-testid="smtp-password"
            />
          </Field>
          <Field label={t('review.smtp.from')} className="sm:col-span-2">
            <Input
              type="email"
              value={form.from}
              onChange={(e) => set('from', e.target.value)}
              placeholder="app@example.invalid"
              data-testid="smtp-from"
            />
          </Field>
          <Field label={t('review.smtp.helo')}>
            <Input value={form.heloName} onChange={(e) => set('heloName', e.target.value)} />
          </Field>
        </div>
        <Field label={t('review.smtp.ca')} help={t('review.smtp.caHelp')}>
          <textarea
            rows={3}
            value={form.caPem}
            onChange={(e) => set('caPem', e.target.value)}
            data-testid="smtp-ca"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 font-mono text-xs"
          />
        </Field>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.rejectUnauthorized}
              onChange={(e) => set('rejectUnauthorized', e.target.checked)}
            />
            {t('review.smtp.rejectUnauthorized')}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.allowInsecureAuth}
              onChange={(e) => set('allowInsecureAuth', e.target.checked)}
            />
            {t('review.smtp.allowInsecureAuth')}
          </label>
        </div>
        {needPassword && (
          <p
            role="status"
            data-testid="smtp-need-password"
            className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200"
          >
            {t('review.smtp.needPassword')}
          </p>
        )}
        {msg && (
          <p
            role={msg.kind === 'err' ? 'alert' : 'status'}
            data-testid={msg.kind === 'err' ? 'smtp-error' : 'smtp-ok'}
            className={`rounded-md px-3 py-2 text-sm ${msg.kind === 'err' ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/20 dark:text-rose-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300'}`}
          >
            {msg.text}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={busy} data-testid="smtp-save">
            {t('admin.save')}
          </Button>
          {data.source === 'settings' && (
            <Button onClick={() => setResetOpen(true)} disabled={busy} data-testid="smtp-reset">
              {t('review.smtp.reset')}
            </Button>
          )}
        </div>
      </form>
      <div className="card space-y-2 p-5" data-testid="smtp-test">
        <h3 className="text-sm font-bold">{t('review.smtp.test')}</h3>
        <p className="text-xs text-slate-500">{t('review.smtp.testHelp')}</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t('review.smtp.testTo')} className="w-72">
            <Input
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              data-testid="smtp-test-to"
            />
          </Field>
          <Button onClick={test} disabled={busy} data-testid="smtp-test-send">
            {t('review.smtp.testSend')}
          </Button>
        </div>
      </div>
      <ReasonModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        tone="primary"
        title={t('review.smtp.reset')}
        hint={t('review.smtp.resetHint')}
        confirmLabel={t('review.smtp.reset')}
        onConfirm={async (reason) => {
          await deleteSmtpSettings(reason)
          setResetOpen(false)
          await load()
        }}
      />
    </div>
  )
}
