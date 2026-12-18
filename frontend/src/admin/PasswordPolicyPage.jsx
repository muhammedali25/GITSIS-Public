import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  PasswordPolicyPage.jsx — Yönetim konsolu "Parola politikası" kartı (Adım 10, 16 §2): en az uzunluk
//  (kullanıcı / yönetici), karakter türü zorunlulukları, en az tür sayısı, parola geçmişi, azami yaş ve
//  uyarı günü. Kayıt GEREKÇELİdir (`reason`, denetim `password_policy.updated`); "Varsayılana dön" =
//  `reset: true`. Kayıtlı politika yoksa bugünkü kurallar geçerlidir (`isDefault`). LDAP hesapları kapsam dışı.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Badge, Button, Field, Input } from '../components/ui/index.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { getPasswordPolicy, savePasswordPolicy } from '../services/adminService.js'
import { errorText } from '../utils/errors.js'

const NUMBERS = [
  ['minLength', 10, 64],
  ['adminMinLength', 12, 64],
  ['minClasses', 0, 4],
  ['historyCount', 0, 24],
  ['maxAgeDays', 0, 3650],
  ['expiryWarningDays', 0, 90],
]
const FLAGS = ['requireUppercase', 'requireLowercase', 'requireDigit', 'requireSymbol']

/** Değişen alanlar (kısmi gövde): sayılar Number'a çevrilir; değişmeyen gönderilmez. */
export function policyChanges(form, base) {
  const out = {}
  for (const [k] of NUMBERS) if (Number(form[k]) !== Number(base[k])) out[k] = Number(form[k])
  for (const k of FLAGS) if (Boolean(form[k]) !== Boolean(base[k])) out[k] = Boolean(form[k])
  return out
}

/** İstemci ön denetimi (sunucu esastır): ilk geçersiz alanın anahtarı ya da null. */
export function invalidField(form) {
  for (const [k, lo, hi] of NUMBERS) {
    const n = Number(form[k])
    if (!Number.isInteger(n) || n < lo || n > hi) return k
  }
  if (Number(form.adminMinLength) < Number(form.minLength)) return 'adminMinLength'
  return null
}

export default function PasswordPolicyPage() {
  const { t } = useLang()
  const [st, setSt] = useState({ loading: true, data: null, error: '' })
  const [form, setForm] = useState(null)
  const [ask, setAsk] = useState(null) // 'save' | 'reset'
  const [notice, setNotice] = useState('')
  const [fieldError, setFieldError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await getPasswordPolicy()
      setSt({ loading: false, data, error: '' })
      setForm({ ...data.policy })
    } catch (err) {
      setSt({ loading: false, data: null, error: errorText(err, t, t('s10.pol.loadError')) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    load()
  }, [load])

  if (st.loading) return <p className="text-sm text-slate-500">{t('app.loading')}</p>
  if (st.error)
    return (
      <p role="alert" className="text-sm text-rose-600" data-testid="pol-error">
        {st.error}
      </p>
    )
  const { data } = st
  const changes = policyChanges(form, data.policy)
  const bad = invalidField(form)
  const dirty = Object.keys(changes).length > 0
  const set = (k, v) => {
    setFieldError('')
    setForm((f) => ({ ...f, [k]: v }))
  }

  const confirm = async (reason) => {
    try {
      const res = await savePasswordPolicy(
        ask === 'reset' ? { reset: true, reason } : { policy: changes, reason },
      )
      setSt({ loading: false, data: res, error: '' })
      setForm({ ...res.policy })
      setNotice(ask === 'reset' ? t('s10.pol.resetDone') : t('s10.pol.saved'))
      setAsk(null)
    } catch (err) {
      if (err?.code === 'INVALID_PASSWORD_POLICY') {
        setFieldError(err.data?.field || '')
        setAsk(null)
        setNotice('')
        return
      }
      throw err
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="password-policy-page">
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <HeadingHelp title={t('s10.pol.title')} help={t('s10.pol.intro')}>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('s10.pol.title')}
            </h2>
          </HeadingHelp>
          <Badge tone={data.isDefault ? 'neutral' : 'info'} data-testid="pol-default-badge">
            {data.isDefault ? t('s10.pol.isDefault') : t('s10.pol.isCustom')}
          </Badge>
        </div>
        {notice && (
          <p
            role="status"
            className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300"
            data-testid="pol-notice"
          >
            {notice}
          </p>
        )}
        {fieldError && (
          <p
            role="alert"
            className="text-[13px] font-medium text-rose-600"
            data-testid="pol-field-error"
          >
            {t('s10.err.INVALID_PASSWORD_POLICY')} ({t(`s10.pol.f.${fieldError}`)})
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {NUMBERS.map(([k, lo, hi]) => (
            <Field
              key={k}
              label={t(`s10.pol.f.${k}`)}
              help={`${lo}–${hi}${k === 'maxAgeDays' || k === 'historyCount' ? ` · ${t('s10.pol.zeroOff')}` : ''}`}
              error={bad === k ? t('s10.pol.invalid') : null}
            >
              <Input
                type="number"
                min={lo}
                max={hi}
                value={form[k]}
                onChange={(e) => set(k, e.target.value)}
                data-testid={`pol-${k}`}
              />
            </Field>
          ))}
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t('s10.pol.classes')}
          </legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {FLAGS.map((k) => (
              <label
                key={k}
                className="inline-flex items-center gap-1.5 text-[13px] text-slate-700 dark:text-slate-200"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                  checked={Boolean(form[k])}
                  onChange={(e) => set(k, e.target.checked)}
                  data-testid={`pol-${k}`}
                />
                {t(`s10.pw.rule.${k}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={!dirty || Boolean(bad)}
            onClick={() => setAsk('save')}
            data-testid="pol-save"
          >
            {t('s10.pol.save')}
          </Button>
          <Button disabled={data.isDefault} onClick={() => setAsk('reset')} data-testid="pol-reset">
            {t('s10.pol.reset')}
          </Button>
        </div>
      </section>
      <section className="card" data-testid="pol-rules">
        <h3 className="mb-1 text-sm font-bold text-slate-900 dark:text-white">
          {t('s10.pol.rules')}
        </h3>
        <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-slate-600 dark:text-slate-300">
          {(data.rules || []).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>
      <ReasonModal
        open={Boolean(ask)}
        onClose={() => setAsk(null)}
        onConfirm={confirm}
        title={ask === 'reset' ? t('s10.pol.resetTitle') : t('s10.pol.saveTitle')}
        hint={t('s10.pol.reasonHint')}
        confirmLabel={ask === 'reset' ? t('s10.pol.reset') : t('s10.pol.save')}
        tone="primary"
      />
    </div>
  )
}
