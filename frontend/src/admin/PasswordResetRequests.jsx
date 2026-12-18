// ============================================================================
//  PasswordResetRequests.jsx — Madde 38: bekleyen "şifremi unuttum" istekleri.
//  Kullanıcılar sayfasının üstünde; bekleyen yoksa hiç görünmez. Çözüm:
//  geçici parola verilir (mevcut PATCH /admin/users/:id — kullanıcı ilk girişte
//  değiştirmek zorundadır) ve istek "çözüldü" kapanır; ya da gerekçeyle reddedilir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import Modal from '../components/common/Modal.jsx'
import { explicitSubmit } from '../components/ui/explicitSubmit.js'
import { updateUser } from '../services/adminService.js'
import { formatDateTime } from '../utils/format.js'
import { usePasswordPolicyState } from '../hooks/usePasswordPolicy.js'
import { generatePassword } from './generatePassword.js'
import { listPasswordResets, resolvePasswordReset, plusErrorText } from './adminPlusService.js'
import '../styles/admin-plus.css'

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

function TempPasswordModal({ row, onClose, onDone }) {
  const { t } = useLang()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const policyState = usePasswordPolicyState(true)
  const policy = policyState.policy || (policyState.failed ? STRICTEST_POLICY : null)
  const [generated, setGenerated] = useState(false)
  const submit = async () => {
    if (busy || !pw) return
    setBusy(true)
    setError('')
    try {
      await updateUser(row.userId, { password: pw })
      await resolvePasswordReset(row.id, 'resolved')
      onDone()
    } catch (err) {
      setError(plusErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('adp.resets.tempTitle')}
      maxWidth="max-w-md"
    >
      <form {...explicitSubmit(submit)} className="space-y-3" data-testid="reset-temp-form">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('adp.resets.tempIntro', {
            user: row.name ? `${row.name} (@${row.username})` : `@${row.username}`,
          })}
        </p>
        {error && (
          <div role="alert" className="ap-note ap-note--error">
            {error}
          </div>
        )}
        <label className="label" htmlFor="ap-temp-pw">
          {t('adp.resets.tempLabel')}
        </label>
        <input
          id="ap-temp-pw"
          className="input"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={pw}
          onChange={(e) => {
            setPw(e.target.value)
            setGenerated(false)
          }}
          required
          data-modal-initial-focus=""
        />
        <button
          type="button"
          className="btn-secondary btn-sm"
          // K1-F6: politika yüklenmeden üretilen parola alt sınırın altında kalabilir.
          disabled={busy || !policy}
          onClick={() => {
            if (!policy) return
            setPw(generatePassword(policy))
            setGenerated(true)
          }}
          data-testid="reset-generate"
        >
          {t('eke.resets.generate')}
        </button>
        {generated && (
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
            {t('eke.resets.generatedNote')}
          </p>
        )}
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('adp.resets.tempHint')}</p>
        <div className="ui-dialog-actions">
          <button type="submit" className="btn-primary" disabled={busy || !pw}>
            {t('adp.resets.tempSubmit')}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function RejectModal({ row, onClose, onDone }) {
  const { t } = useLang()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await resolvePasswordReset(row.id, 'rejected', note.trim() || undefined)
      onDone()
    } catch (err) {
      setError(plusErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('adp.resets.rejectTitle')}
      maxWidth="max-w-md"
    >
      <form {...explicitSubmit(submit)} className="space-y-3" data-testid="reset-reject-form">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('adp.resets.rejectIntro', { user: `@${row.username}` })}
        </p>
        {error && (
          <div role="alert" className="ap-note ap-note--error">
            {error}
          </div>
        )}
        <label className="label" htmlFor="ap-reject-note">
          {t('adp.resets.note')}
        </label>
        <textarea
          id="ap-reject-note"
          className="input"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="ui-dialog-actions">
          <button type="submit" className="btn-danger" disabled={busy}>
            {t('adp.resets.reject')}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export default function PasswordResetRequests({ onChanged }) {
  const { t } = useLang()
  const [rows, setRows] = useState([])
  const [modal, setModal] = useState(null) // { kind: 'temp'|'reject', row }

  const reload = useCallback(async () => {
    try {
      const res = await listPasswordResets()
      setRows(res?.data || [])
    } catch {
      // Liste alinamazsa kart gizli kalir (kullanici tablosu kendi hatasini gosterir).
      setRows([])
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  if (!rows.length) return null
  const done = () => {
    setModal(null)
    reload()
    onChanged?.()
  }
  return (
    <section
      className="card ap-resets"
      data-testid="reset-requests"
      aria-labelledby="ap-resets-title"
    >
      <div className="mb-2 flex items-center gap-2">
        <h2 id="ap-resets-title" className="text-sm font-bold text-slate-800 dark:text-slate-100">
          {t('adp.resets.title')}
        </h2>
        {rows.length > 0 && (
          <span
            className="ap-count"
            data-testid="reset-badge"
            aria-label={t('adp.resets.badge', { n: rows.length })}
          >
            {rows.length}
          </span>
        )}
      </div>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{t('adp.resets.intro')}</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center gap-3 py-2"
            data-testid={`reset-row-${r.id}`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                {r.name || r.username}{' '}
                <span className="font-normal text-slate-500">@{r.username}</span>
                {r.rateLimited && (
                  <span
                    className="ap-tag-warn ml-2"
                    title={t('adp.resets.rateLimitedHint')}
                    data-testid={`reset-ratelimited-${r.id}`}
                  >
                    {t('adp.resets.rateLimited')}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {formatDateTime(r.createdAt)}
                {r.linkActive ? ` · ${t('adp.resets.linkSent')}` : ''}
                {!r.hasEmail ? ` · ${t('adp.resets.noEmail')}` : ''}
              </div>
            </div>
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setModal({ kind: 'temp', row: r })}
            >
              {t('adp.resets.temp')}
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setModal({ kind: 'reject', row: r })}
            >
              {t('adp.resets.reject')}
            </button>
          </li>
        ))}
      </ul>
      {modal?.kind === 'temp' && (
        <TempPasswordModal row={modal.row} onClose={() => setModal(null)} onDone={done} />
      )}
      {modal?.kind === 'reject' && (
        <RejectModal row={modal.row} onClose={() => setModal(null)} onDone={done} />
      )}
    </section>
  )
}
