// ============================================================================
//  PasswordPolicyPage.jsx — Yönetim konsolu "Parola politikası" kartı (Adım 10, 16 §2): en az uzunluk
//  (kullanıcı / yönetici), karakter türü zorunlulukları, en az tür sayısı, parola geçmişi, azami yaş ve
//  uyarı günü. Kayıt GEREKÇELİdir (`reason`, denetim `password_policy.updated`); "Varsayılana dön" =
//  `reset: true`. Kayıtlı politika yoksa bugünkü kurallar geçerlidir (`isDefault`). LDAP hesapları kapsam dışı.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Button, Field, Input } from '../components/ui/index.js'
import FormCard from '../components/common/FormCard.jsx'
import { FORM_GRID } from '../components/common/pageClasses.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { getPasswordPolicy, savePasswordPolicy } from '../services/adminService.js'
import { errorText } from '../utils/errors.js'
import { policyRuleList } from '../utils/passwordPolicy.js'
import { AdminCheck, AdminFormBar, AdminLoading, AdminNote } from './AdminParts.jsx'

const NUMBERS = [
  ['minLength', 8, 64],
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

  if (st.loading) return <AdminLoading text={t('app.loading')} />
  if (st.error)
    return (
      <AdminNote tone="err" role="alert" data-testid="pol-error">
        {st.error}
      </AdminNote>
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
    <div className="space-y-3" data-testid="password-policy-page">
      <div className={FORM_GRID}>
        <FormCard id="pol-numbers-title" title={t('adp.pol.numbers')}>
          <div className="grid gap-3 sm:grid-cols-2">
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
        </FormCard>
        <FormCard id="pol-classes-title" title={t('s10.pol.classes')}>
          <div
            role="group"
            aria-labelledby="pol-classes-title"
            className="grid gap-x-3 sm:grid-cols-2"
          >
            {FLAGS.map((k) => (
              <AdminCheck
                key={k}
                checked={Boolean(form[k])}
                onChange={(e) => set(k, e.target.checked)}
                data-testid={`pol-${k}`}
              >
                {t(`s10.pw.rule.${k}`)}
              </AdminCheck>
            ))}
          </div>
          <div className="border-t border-ui-line pt-3" data-testid="pol-rules">
            <h3 className="text-sm font-bold text-ui-text">{t('s10.pol.rules')}</h3>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[13px] text-ui-text-2">
              <li>
                {t('s10.pol.lengths', {
                  n: data.policy.minLength,
                  admin: data.policy.adminMinLength,
                })}
              </li>
              {policyRuleList(data.policy)
                .filter((r) => !['minLength', 'maxBytes'].includes(r.key))
                .map((r) => (
                  <li key={r.key}>{t(`s10.pw.rule.${r.key}`, r.params)}</li>
                ))}
            </ul>
          </div>
        </FormCard>
      </div>
      <AdminFormBar
        status={
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <span data-testid="pol-default-badge">
              {data.isDefault ? t('s10.pol.isDefault') : t('s10.pol.isCustom')}
            </span>
            {notice && (
              <AdminNote tone="ok" inline role="status" data-testid="pol-notice">
                {notice}
              </AdminNote>
            )}
            {fieldError && (
              <AdminNote tone="err" inline role="alert" data-testid="pol-field-error">
                {t('s10.err.INVALID_PASSWORD_POLICY')} ({t(`s10.pol.f.${fieldError}`)})
              </AdminNote>
            )}
          </div>
        }
      >
        <Button
          variant="ghost"
          disabled={data.isDefault}
          onClick={() => setAsk('reset')}
          data-testid="pol-reset"
        >
          {t('s10.pol.reset')}
        </Button>
        <Button
          variant="soft"
          disabled={!dirty || Boolean(bad)}
          onClick={() => setAsk('save')}
          data-testid="pol-save"
        >
          {t('s10.pol.save')}
        </Button>
      </AdminFormBar>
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
