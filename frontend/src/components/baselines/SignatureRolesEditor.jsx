// ============================================================================
//  SignatureRolesEditor.jsx — Proje ayarları: baseline imza anlamları (baselineSignatureRoles).
//  Anahtar, TR / EN etiket, zorunlu, dört göz, sıra; en çok 10 anlam. Yalnız proje lideri değiştirir
//  (gerekçe zorunlu; denetlenir); varsayılana dönme. Değişiklik mevcut imza satırlarını değiştirmez.
//  Sözleşme: 11 §4.1 (PUT /baseline-signature-roles { roles, reason } | { reset: true, reason }).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, Input } from '../ui/index.js'
import HeadingHelp from '../common/HeadingHelp.jsx'
import { getSignatureRoles, putSignatureRoles } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'

export const ROLE_KEY_RE = /^[a-z][a-z0-9_-]{1,31}$/
const MAX_ROLES = 10

const withOrder = (roles) => roles.map((r, i) => ({ ...r, order: i + 1 }))

export default function SignatureRolesEditor() {
  const { activeProjectId } = useProject()
  const { isProjectLead } = useAuth()
  const { t } = useLang()
  const [saved, setSaved] = useState(null)
  const [roles, setRoles] = useState([])
  const [isDefault, setIsDefault] = useState(true)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const apply = useCallback((res) => {
    setSaved(res.roles)
    setRoles(res.roles.map((r) => ({ ...r })))
    setIsDefault(Boolean(res.isDefault))
    setReason('')
  }, [])

  const load = useCallback(async () => {
    if (!activeProjectId) return
    setLoading(true)
    setError('')
    try {
      apply(await getSignatureRoles(activeProjectId))
    } catch (e) {
      setError(baselineErrorText(e, t))
    } finally {
      setLoading(false)
    }
  }, [activeProjectId, apply, t])
  useEffect(() => {
    load()
  }, [load])

  const ro = !isProjectLead
  const update = (i, patch) =>
    setRoles((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const move = (i, d) =>
    setRoles((rs) => {
      const j = i + d
      if (j < 0 || j >= rs.length) return rs
      const next = [...rs]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  const keys = roles.map((r) => r.key)
  const keyError = (r, i) =>
    !ROLE_KEY_RE.test(r.key || '')
      ? t('bl.roles.keyInvalid')
      : keys.indexOf(r.key) !== i
        ? t('bl.roles.keyDuplicate')
        : ''
  const valid =
    roles.length >= 1 &&
    roles.length <= MAX_ROLES &&
    roles.every(
      (r, i) => !keyError(r, i) && String(r.label || '').trim() && String(r.labelEn || '').trim(),
    )
  const dirty = JSON.stringify(withOrder(roles)) !== JSON.stringify(withOrder(saved || []))
  const reasonOk = reason.trim().replace(/[^\p{L}\p{N}]/gu, '').length >= 3

  const save = async (body) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      apply(await putSignatureRoles(activeProjectId, { ...body, reason: reason.trim() }))
      setNotice(t('bl.roles.saved'))
    } catch (e) {
      setError(baselineErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  if (loading)
    return (
      <p role="status" className="gx-wait p-4 text-[13px] text-ui-text-3">
        {t('app.loading')}
      </p>
    )
  return (
    <section
      aria-labelledby="sigroles-h"
      className="card space-y-3 p-4"
      data-testid="signature-roles"
    >
      <div>
        <HeadingHelp
          title={t('bl.roles.title')}
          help={ro ? t('bl.roles.readOnly') : t('bl.roles.desc')}
        >
          <h3 id="sigroles-h" className="text-sm font-bold text-ui-text">
            {t('bl.roles.title')}
          </h3>
        </HeadingHelp>
        {isDefault && (
          <p className="text-xs text-ui-text-3" data-testid="roles-default">
            {t('bl.roles.isDefault')}
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] [&_:is(td,th):first-child]:pl-0 [&_:is(td,th):last-child]:pr-0">
          <caption className="sr-only">{t('bl.roles.title')}</caption>
          <thead className="text-xs text-ui-text-2">
            <tr>
              {['key', 'label', 'labelEn', 'required', 'fourEyes'].map((k) => (
                <th key={k} scope="col" className="px-2 py-1 text-left font-semibold">
                  {t(`bl.roles.col.${k}`)}
                </th>
              ))}
              <th scope="col" className="px-2 py-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {roles.map((r, i) => {
              const ke = keyError(r, i)
              return (
                <tr key={i} data-testid={`role-row-${i}`}>
                  <td className="px-2 py-1">
                    <Input
                      value={r.key}
                      disabled={ro}
                      onChange={(e) => update(i, { key: e.target.value })}
                      aria-label={t('bl.roles.col.key')}
                      aria-invalid={ke ? true : undefined}
                      data-testid={`role-key-${i}`}
                      className="font-mono"
                    />
                    {ke && <span className="text-[11px] text-ui-err">{ke}</span>}
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      value={r.label}
                      disabled={ro}
                      onChange={(e) => update(i, { label: e.target.value })}
                      aria-label={t('bl.roles.col.label')}
                      data-testid={`role-label-${i}`}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Input
                      value={r.labelEn}
                      disabled={ro}
                      onChange={(e) => update(i, { labelEn: e.target.value })}
                      aria-label={t('bl.roles.col.labelEn')}
                      data-testid={`role-labelEn-${i}`}
                    />
                  </td>
                  <td className="px-2 py-1 text-center">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={Boolean(r.required)}
                        disabled={ro}
                        onChange={(e) => update(i, { required: e.target.checked })}
                        aria-label={t('bl.roles.col.required')}
                        data-testid={`role-required-${i}`}
                      />
                    </label>
                  </td>
                  <td className="px-2 py-1 text-center">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={Boolean(r.fourEyes)}
                        disabled={ro}
                        onChange={(e) => update(i, { fourEyes: e.target.checked })}
                        aria-label={t('bl.roles.col.fourEyes')}
                        data-testid={`role-fourEyes-${i}`}
                      />
                    </label>
                  </td>
                  <td className="whitespace-nowrap px-2 py-1 text-right">
                    {!ro && (
                      <>
                        <Button
                          variant="ghost"
                          className="w-8 !px-0"
                          onClick={() => move(i, -1)}
                          disabled={i === 0}
                          aria-label={t('bl.roles.up')}
                        >
                          <Mark>↑</Mark>
                        </Button>
                        <Button
                          variant="ghost"
                          className="w-8 !px-0"
                          onClick={() => move(i, 1)}
                          disabled={i === roles.length - 1}
                          aria-label={t('bl.roles.down')}
                        >
                          <Mark>↓</Mark>
                        </Button>
                        <Button
                          variant="ghost"
                          className="w-8 !px-0"
                          onClick={() => setRoles((rs) => rs.filter((_, j) => j !== i))}
                          disabled={roles.length <= 1}
                          aria-label={t('bl.roles.remove')}
                          data-testid={`role-remove-${i}`}
                        >
                          <Mark>×</Mark>
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!ro && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() =>
                setRoles((rs) => [
                  ...rs,
                  {
                    key: '',
                    label: '',
                    labelEn: '',
                    required: false,
                    fourEyes: false,
                    order: rs.length + 1,
                  },
                ])
              }
              disabled={roles.length >= MAX_ROLES}
              data-testid="role-add"
            >
              {t('bl.roles.add')}
            </Button>
          </div>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('policy.reason')}
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('policy.reasonPh')}
              data-testid="roles-reason"
              className="mt-1"
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {notice && (
              <span
                role="status"
                className="mr-auto text-[13px] text-ui-ok"
                data-testid="roles-notice"
              >
                {notice}
              </span>
            )}
            <Button
              disabled={busy || isDefault || !reasonOk}
              onClick={() => save({ reset: true })}
              data-testid="roles-reset"
            >
              {t('bl.roles.reset')}
            </Button>
            <Button
              variant="soft"
              disabled={busy || !dirty || !valid || !reasonOk}
              onClick={() => save({ roles: withOrder(roles) })}
              data-testid="roles-save"
            >
              {t('policy.save')}
            </Button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-ui-err" data-testid="roles-error">
          {error}
        </p>
      )}
    </section>
  )
}
