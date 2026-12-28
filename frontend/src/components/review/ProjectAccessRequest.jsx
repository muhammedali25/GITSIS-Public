import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { decideProjectAccess, getProjectAccessRoles } from '../../services/reviewService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { emitNotice } from '../../utils/notify.js'
import { roleDisplayName } from '../../utils/roles.js'
import { Badge, Button, Dialog, Field, Select } from '../ui/index.js'

const NOTE_LIMIT = 500

// Mount only for the request being reviewed. A different project, request or
// newly opened dialog must never inherit an earlier role selection or note.
function AccessDecision({ row, onClose, onDecided, onReload }) {
  const { t } = useLang()
  const [roles, setRoles] = useState(null)
  const [roleKey, setRoleKey] = useState('')
  const [presetKey, setPresetKey] = useState('')
  const [rolesFailed, setRolesFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(null)
  const [error, setError] = useState('')

  // Talebe başka biri karar vermiş ya da erişim değişmiş.
  const leaveStale = () => {
    emitNotice('review.access.stale', 'info')
    onClose()
    onReload?.(row.projectId)
  }

  useEffect(() => {
    let active = true
    // Yalnız talep edenin taşıdığı roller döner. Tek rol varsa seçili gelir.
    getProjectAccessRoles(row.projectId, row.id)
      .then(({ roles, defaultRoleKey }) => {
        if (!active) return
        const preset = roles.length === 1 ? roles[0].key : defaultRoleKey
        const key = roles.some((r) => r.key === preset) ? preset : ''
        setRoles(roles)
        setPresetKey(key)
        setRoleKey(key)
      })
      .catch((err) => {
        if (!active) return
        if (err.code === 'ACCESS_REQUEST_CLOSED') leaveStale()
        else setRolesFailed(true)
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.projectId, row.id, attempt])

  const reloadRoles = () => {
    setRoleKey('')
    setRoles(null)
    setRolesFailed(false)
    setAttempt((n) => n + 1)
  }
  const canApprove = Boolean(roleKey && roles?.some((r) => r.key === roleKey))
  const decide = async (decision) => {
    if (saving || (decision === 'approve' && !canApprove) || note.length > NOTE_LIMIT) return
    setSaving(decision)
    setError('')
    try {
      const { status } = await decideProjectAccess(row.projectId, row.id, {
        decision,
        ...(decision === 'approve' && { roleKey }),
        ...(note.trim() && { note: note.trim() }),
      })
      emitNotice(
        status === 'approved' ? 'review.access.approved' : 'review.access.rejected',
        'success',
      )
      onDecided()
    } catch (err) {
      setSaving(null)
      if (['INVALID_PROJECT_ROLE', 'ROLE_NOT_HELD'].includes(err.code)) {
        reloadRoles()
        setError(t('review.access.roleChanged'))
      } else if ([403, 404, 409].includes(err.status)) {
        leaveStale()
      } else {
        setError(errorText(err, t, t('review.access.failed')))
      }
    }
  }

  return (
    <Dialog
      open
      persistent
      dirty={Boolean(note || roleKey !== presetKey || saving)}
      title={t('review.access.title')}
      subtitle={row.projectName}
      maxWidth="max-w-lg"
      onClose={() => !saving && onClose()}
      footer={
        <>
          {/* Kişinin projeye uygun rolü yoksa onaylanacak bir şey yoktur. */}
          {roles?.length !== 0 && (
            <Button
              variant="primary"
              loading={saving === 'approve'}
              disabled={Boolean(saving) || !canApprove}
              onClick={() => decide('approve')}
            >
              {t('review.access.approve')}
            </Button>
          )}
          <Button
            variant="danger"
            loading={saving === 'reject'}
            disabled={Boolean(saving)}
            onClick={() => decide('reject')}
          >
            {t('review.access.reject')}
          </Button>
          <Button disabled={Boolean(saving)} onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-ui-text">
        <div>
          <p className="break-words font-semibold">{row.requesterName || row.requesterId}</p>
          <p className="text-xs text-ui-text-3">{formatDateTime(row.createdAt)}</p>
          <p className="mt-3 text-xs font-semibold text-ui-text-2">{t('review.access.reason')}</p>
          <p className="mt-1 whitespace-pre-wrap break-words">
            {row.reason || t('review.access.noReason')}
          </p>
        </div>
        {rolesFailed ? (
          <div className="flex flex-wrap items-center gap-2">
            <span role="alert" className="text-ui-err">
              {t('review.access.rolesFailed')}
            </span>
            <Button size="sm" disabled={Boolean(saving)} onClick={reloadRoles}>
              {t('app.retry')}
            </Button>
          </div>
        ) : roles === null ? (
          <p role="status">{t('app.loading')}</p>
        ) : roles.length === 0 ? (
          <p role="status">{t('review.access.noRoles')}</p>
        ) : (
          <Field label={t('review.access.role')} help={t('review.access.roleHint')}>
            <Select
              value={roleKey}
              disabled={Boolean(saving)}
              onChange={(e) => setRoleKey(e.target.value)}
            >
              <option value="">{t('review.access.chooseRole')}</option>
              {roles.map((role) => (
                <option key={role.key} value={role.key}>
                  {roleDisplayName(role.key, role.name, t)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field
          label={t('review.access.note')}
          help={`${t('review.access.noteHint')} · ${note.length} / ${NOTE_LIMIT}`}
        >
          <textarea
            rows={3}
            maxLength={NOTE_LIMIT}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 text-[13px]"
            value={note}
            disabled={Boolean(saving)}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        {error && (
          <p role="alert" className="text-ui-err">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export default function ProjectAccessRequest({ row, onReload }) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const [decided, setDecided] = useState(false)
  if (decided) return null
  return (
    <li
      className="col-span-full flex items-start gap-3 px-4 py-2 hover:bg-ui-surface-2"
      data-testid={`inbox-access-${row.id}`}
    >
      <div className="min-w-0 flex-1">
        <p
          data-row-title=""
          className="break-words text-[13px] font-semibold leading-5 text-ui-text"
        >
          {row.requesterName || row.requesterId}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ui-text-3">
          <Badge tone="info">{t('review.access.pending')}</Badge>
          <span className="min-w-0 break-words">
            {row.projectName} · {formatDateTime(row.createdAt)}
          </span>
          {row.reason && (
            <p className="line-clamp-2 min-w-0 basis-full break-words text-ui-text-2">
              {row.reason}
            </p>
          )}
        </div>
      </div>
      <span className="-mr-2 flex h-5 shrink-0 items-center">
        <Button size="sm" variant="ghost" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {t('review.access.review')}
        </Button>
      </span>
      {open && (
        <AccessDecision
          row={row}
          onClose={() => setOpen(false)}
          onReload={onReload}
          onDecided={() => {
            setDecided(true)
            onReload?.(row.projectId)
          }}
        />
      )}
    </li>
  )
}
