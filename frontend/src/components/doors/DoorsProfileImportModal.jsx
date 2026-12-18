// ============================================================================
//  DoorsProfileImportModal.jsx — DOORS eşleme profilini JSON'dan içe aktarma (18 §7.1 `POST /doors/profiles/import`
//  { profile, key?, name?, reason }). Anahtar projede benzersizdir; aynı anahtarlı profil varsa sunucu 409 verir,
//  bu yüzden anahtar ve ad (JSON'daki değerle dolu) burada değiştirilebilir. Gerekçe zorunludur.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { importDoorsProfile } from '../../services/integrationService.js'
import { PROFILE_KEY_RE } from '../../utils/doorsUtils.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'

const TEXTAREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text'
const reasonOk = (r) => String(r || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

export default function DoorsProfileImportModal({ projectId, profile, onClose, onImported }) {
  const { t } = useLang()
  const [key, setKey] = useState(String(profile?.key || ''))
  const [name, setName] = useState(String(profile?.name || ''))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [touched, setTouched] = useState(false)

  const problem = !PROFILE_KEY_RE.test(key)
    ? 'key'
    : !name.trim()
      ? 'name'
      : !reasonOk(reason)
        ? 'reason'
        : null
  const bad = (f) => (touched && problem === f ? t(`int.doors.problem.${f}`) : null)

  const submit = async () => {
    setTouched(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const saved = await importDoorsProfile(projectId, {
        profile,
        key,
        name: name.trim(),
        reason: reason.trim(),
      })
      onImported?.(saved)
    } catch (e) {
      setError(integrationErrorText(e, t, t('form.saveError')))
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('int.doors.profile.importTitle')}
      subtitle={`${profile?.name || ''} (${profile?.key || ''})`}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            aria-disabled={Boolean(problem) || undefined}
            data-testid="doors-import-confirm"
          >
            {t('int.doors.profile.import')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-3"
        data-testid="doors-profile-import-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <p className="text-[13px] text-ui-text-3">{t('int.doors.profile.importHint')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('int.doors.profile.name')} error={bad('name')}>
            <Input
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
              data-testid="doors-import-name"
            />
          </Field>
          <Field
            label={t('int.doors.profile.key')}
            help={t('int.doors.profile.importKeyHint')}
            error={bad('key')}
          >
            <Input
              value={key}
              maxLength={64}
              onChange={(e) => setKey(e.target.value)}
              data-testid="doors-import-key"
            />
          </Field>
        </div>
        <Field
          label={t('int.doors.profile.reason')}
          help={t('int.doors.profile.reasonHint')}
          error={bad('reason')}
        >
          <textarea
            rows={2}
            maxLength={500}
            className={TEXTAREA}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            data-testid="doors-import-reason"
          />
        </Field>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="doors-import-op-error"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
