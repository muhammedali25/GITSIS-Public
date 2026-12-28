// ============================================================================
//  TempPasswordDialog.jsx — Yöneticinin başka bir hesaba geçici parola belirlemesi. Kullanıcılar
//  menüsü ("Parolayı sıfırla") ve parola sıfırlama istekleri aynı pencereyi açar; hesap açma formu
//  yalnız alanı (`TempPasswordField`) kullanır. Parola yalnız pencere açıkken bellekte durur,
//  bildirime ya da denetim kaydına yazılmaz.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import Modal from '../components/common/Modal.jsx'
import PasswordInput from '../components/common/PasswordInput.jsx'
import PasswordRules from '../components/common/PasswordRules.jsx'
import { explicitSubmit } from '../components/ui/explicitSubmit.js'
import { usePasswordPolicyState } from '../hooks/usePasswordPolicy.js'
import {
  minPasswordLength,
  passwordErrorText,
  policyViolation,
  violationText,
} from '../utils/passwordPolicy.js'
import { generatePassword } from './generatePassword.js'
import { AdminNote } from './AdminParts.jsx'
import { plusErrorText } from './adminPlusService.js'

// K2-F6: politika okunamazsa üretici en katı politikaya göre üretir (64 karakter, bütün sınıflar);
// sunucu parolayı yine kendi politikasıyla denetler.
const STRICTEST_POLICY = Object.freeze({
  minLength: 64,
  adminMinLength: 64,
  requireUppercase: true,
  requireLowercase: true,
  requireDigit: true,
  requireSymbol: true,
  minClasses: 4,
})

/** Parola kutusu, "Parola üret" ve kural listesi. `policyState`: usePasswordPolicyState çıktısı. */
export function TempPasswordField({
  id,
  label,
  value,
  onChange,
  policyState,
  roleKey,
  disabled,
  ...input
}) {
  const { t } = useLang()
  const [shown, setShown] = useState(false)
  const [generated, setGenerated] = useState(false)
  // K1-F6: politika yüklenmeden üretilen parola alt sınırın altında kalabilir.
  const generator = policyState.policy || (policyState.failed ? STRICTEST_POLICY : null)
  return (
    <div className="space-y-2">
      <div>
        <label className="label" htmlFor={id}>
          {label}
        </label>
        <PasswordInput
          {...input}
          id={id}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value)
            setGenerated(false)
          }}
          shown={shown}
          onShownChange={setShown}
          required
        />
        <PasswordRules
          policy={policyState.policy}
          user={{ roleKey }}
          fallbackMin={minPasswordLength({ roleKey })}
          value={value}
        />
      </div>
      <button
        type="button"
        className="btn-secondary btn-sm"
        disabled={disabled || !generator}
        onClick={() => {
          onChange(generatePassword(generator))
          setGenerated(true)
          setShown(true)
        }}
        data-testid="reset-generate"
      >
        {t('eke.resets.generate')}
      </button>
      {generated && (
        <p role="status" className="text-[13px] text-ui-text-2">
          {t('eke.resets.generatedNote')}
        </p>
      )}
    </div>
  )
}

/**
 * @param user      { name, username, roleKey }
 * @param onSubmit  async (parola) => void; hata fırlatırsa pencerede gösterilir
 */
export default function TempPasswordDialog({ user, submitLabel, onSubmit, onClose, onDone }) {
  const { t } = useLang()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const policyState = usePasswordPolicyState(true)
  const submit = async () => {
    if (busy || !pw) return
    const violation = policyViolation(pw, policyState.policy, user)
    if (violation) {
      setError(violationText(violation, t))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSubmit(pw)
      onDone()
    } catch (err) {
      setError(
        ['PASSWORD_POLICY', 'PASSWORD_REUSED'].includes(err?.code)
          ? passwordErrorText(err, t)
          : plusErrorText(err, t, t('form.saveError')),
      )
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      dirty={Boolean(pw)}
      onClose={busy ? () => {} : onClose}
      title={t('admin.user.resetTitle')}
      maxWidth="max-w-md"
      footer={
        <>
          <button type="submit" form="ap-temp-form" className="btn-primary" disabled={busy || !pw}>
            {submitLabel}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <form
        id="ap-temp-form"
        {...explicitSubmit(submit)}
        className="space-y-3"
        data-testid="reset-temp-form"
      >
        <p className="text-[13px] text-ui-text-2">
          {t('adp.resets.tempIntro', {
            user: user.name ? `${user.name} (@${user.username})` : `@${user.username}`,
          })}
        </p>
        {error && (
          <AdminNote tone="err" inline role="alert">
            {error}
          </AdminNote>
        )}
        <TempPasswordField
          id="ap-temp-pw"
          label={t('adp.resets.tempLabel')}
          value={pw}
          onChange={setPw}
          policyState={policyState}
          roleKey={user.roleKey}
          disabled={busy}
          data-modal-initial-focus=""
        />
        <p className="text-xs text-ui-text-3">{t('admin.user.resetEffect')}</p>
      </form>
    </Modal>
  )
}
