// ============================================================================
//  PasswordResetRequests.jsx — Madde 38: bekleyen "şifremi unuttum" istekleri.
//  Kullanıcılar sayfasının üstünde; bekleyen yoksa hiç görünmez. Çözüm:
//  geçici parola verilir ve istek aynı işlemde kapanır (PATCH /admin/users/:id, `resetRequestId`;
//  kullanıcı ilk girişte parolasını değiştirir) ya da istek gerekçeyle reddedilir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import ListCard from '../components/common/ListCard.jsx'
import Modal from '../components/common/Modal.jsx'
import { Badge, Button } from '../components/ui/index.js'
import { explicitSubmit } from '../components/ui/explicitSubmit.js'
import { updateUser } from '../services/adminService.js'
import { formatDateTime } from '../utils/format.js'
import { emitNotice } from '../utils/notify.js'
import { AdminNote } from './AdminParts.jsx'
import TempPasswordDialog from './TempPasswordDialog.jsx'
import { listPasswordResets, resolvePasswordReset, plusErrorText } from './adminPlusService.js'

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
      emitNotice(
        'admin.saved.resetRejected',
        'success',
        { name: row.name || row.username },
        { check: true },
      )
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
      footer={
        <>
          <button type="submit" form="ap-reject-form" className="btn-danger" disabled={busy}>
            {t('adp.resets.reject')}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <form
        id="ap-reject-form"
        {...explicitSubmit(submit)}
        className="space-y-3"
        data-testid="reset-reject-form"
      >
        <p className="text-[13px] text-ui-text-2">
          {t('adp.resets.rejectIntro', { user: `@${row.username}` })}
        </p>
        {error && (
          <AdminNote tone="err" inline role="alert">
            {error}
          </AdminNote>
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
      </form>
    </Modal>
  )
}

export default function PasswordResetRequests({ onChanged, roleKeyOf }) {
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

  // Açık pencere, liste boşalsa da durur: kapanmış isteğin nedeni pencerede yazar.
  if (!rows.length && !modal) return null
  const done = (result) => {
    setModal(null)
    reload()
    onChanged?.(result)
  }
  return (
    <ListCard
      id="ap-resets-title"
      className="shrink-0"
      data-testid="reset-requests"
      title={t('adp.resets.title')}
      help={t('adp.resets.intro')}
      count={
        rows.length > 0 && (
          <span data-testid="reset-badge">{t('adp.resets.badge', { n: rows.length })}</span>
        )
      }
    >
      <ul className="divide-y divide-ui-line">
        {rows.map((r) => (
          <li
            key={r.id}
            className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-1.5 text-[13px]"
            data-testid={`reset-row-${r.id}`}
          >
            <span className="min-w-0 flex-1 basis-60 break-words text-ui-text">
              {r.name || r.username} <span className="text-ui-text-3">@{r.username}</span>
              {r.rateLimited && (
                <Badge
                  tone="warn"
                  className="ml-2 align-middle"
                  title={t('adp.resets.rateLimitedHint')}
                  data-testid={`reset-ratelimited-${r.id}`}
                >
                  {t('adp.resets.rateLimited')}
                </Badge>
              )}
            </span>
            <span className="tabular-nums text-ui-text-2">
              {formatDateTime(r.createdAt)}
              {r.linkActive ? ` · ${t('adp.resets.linkSent')}` : ''}
              {!r.hasEmail ? ` · ${t('adp.resets.noEmail')}` : ''}
            </span>
            <span className="-mr-3 flex items-center">
              <Button variant="ghost" onClick={() => setModal({ kind: 'temp', row: r })}>
                {t('adp.resets.temp')}
              </Button>
              <Button variant="ghost" onClick={() => setModal({ kind: 'reject', row: r })}>
                {t('adp.resets.reject')}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {modal?.kind === 'temp' && (
        <TempPasswordDialog
          user={{
            name: modal.row.name,
            username: modal.row.username,
            roleKey: roleKeyOf?.(modal.row.userId),
          }}
          submitLabel={t('adp.resets.tempSubmit')}
          onSubmit={async (password) => {
            try {
              await updateUser(modal.row.userId, { password, resetRequestId: modal.row.id })
            } catch (err) {
              if (err?.code === 'RESET_REQUEST_CLOSED') reload()
              throw err
            }
          }}
          onClose={() => setModal(null)}
          onDone={() => done({ passwordFor: modal.row.name || modal.row.username })}
        />
      )}
      {modal?.kind === 'reject' && (
        <RejectModal row={modal.row} onClose={() => setModal(null)} onDone={() => done()} />
      )}
    </ListCard>
  )
}
