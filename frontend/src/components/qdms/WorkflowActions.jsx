import { useEffect, useId, useState } from 'react'
import { getTemplate } from '../../services/templateService.js'
import { Button } from '../ui/index.js'
import { SecretInput } from '../ui/Field.jsx'
import { explicitSubmit } from '../ui/explicitSubmit.js'
import { field } from './Participants.jsx'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function TemplatePicker({ projectId, typeKey, q, value, onChange }) {
  const [templates, setTemplates] = useState([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!typeKey) return
    let active = true
    getTemplate(projectId, typeKey)
      .then((result) => {
        if (!active) return
        const versions = result?.versions || []
        const unique = new Map()
        for (const v of [result?.active, ...versions]) {
          if (uuid.test(v?.id)) unique.set(v.id, v)
        }
        setTemplates([...unique.values()])
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [projectId, typeKey])
  return (
    <div>
      <label className="font-semibold">
        {q('template')}
        <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{q('automatic')}</option>
          {value && !templates.some((t) => t.id === value) && (
            <option value={value}>{value}</option>
          )}
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.fileName} · v{t.version}
              {t.isActive ? ' · ' + q('active') : ''}
            </option>
          ))}
        </select>
      </label>
      {failed && <p className="mt-1 text-xs text-ui-text-2">{q('unavailableTemplate')}</p>}
      <p className="mt-2 text-ui-text-2">{q('freeze')}</p>
    </div>
  )
}

export default function WorkflowActions({
  data,
  policy,
  projectId,
  doc,
  q,
  run,
  disabled,
  editing,
  onSave,
}) {
  const [template, setTemplate] = useState(uuid.test(data.templateId) ? data.templateId : '')
  const [destination, setDestination] = useState('')
  const [password, setPassword] = useState('')
  const passwordId = useId()
  const [reason, setReason] = useState('')
  const pending = data.pendingAction
  // canRetry sunucuda bekleyen işlemi başlatan kullanıcı için hesaplanır.
  const action = pending
    ? data.rights.canRetry
      ? 'retry'
      : pending === 'publish' && data.rights.canRecover && 'recover'
    : policy.approve
      ? 'approve'
      : policy.publish
        ? 'publish'
        : policy.advance
  const sign =
    (action === 'approve' || (action === 'retry' && pending === 'approve')) &&
    data.requiresSignature === true
  const blocked =
    disabled ||
    editing ||
    (sign && !password) ||
    (action === 'recover' && (!reason.trim() || /\p{Cc}/u.test(reason))) ||
    (action === 'publish' && !data.destinations.includes(destination))
  const label = (key) => q(['review', 'control'].includes(key) ? key + 'Action' : key)
  if (!pending && !action) return null

  function submit() {
    if (!action || blocked) return
    const body = {}
    if (sign) body.password = password
    if (action === 'publish') body.destination = destination
    if (action === 'recover') body.reason = reason.trim()
    if (action === 'submit' && template) body.templateId = template
    setPassword('')
    void run(action, body)
  }
  return (
    <form
      {...explicitSubmit(submit)}
      className="space-y-3 rounded-lg border border-ui-line bg-ui-surface-2 p-3"
    >
      {pending && (
        <p role="status" className="font-semibold">
          {q('pending')} · {label(pending)}
        </p>
      )}
      {pending && (
        <p>
          {q(
            action === 'recover'
              ? 'recoverHint'
              : data.rights.canRetry
                ? 'retryHint'
                : 'retryOther',
          )}
        </p>
      )}
      {action === 'recover' && (
        <label className="block font-semibold">
          {q('recoverReason')}
          <input
            type="text"
            maxLength={500}
            required
            disabled={disabled}
            value={reason}
            className={field}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      )}
      {action === 'submit' && <p className="text-xs text-ui-text-2">{q('sizeHint')}</p>}
      {action === 'submit' && (
        <TemplatePicker
          projectId={projectId}
          typeKey={doc.type?.key || doc.typeKey}
          q={q}
          value={template}
          onChange={setTemplate}
        />
      )}
      {action === 'publish' && (
        <label className="block font-semibold">
          {q('destination')}
          <select
            required
            className={field}
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            <option value="">{q('select')}</option>
            {data.destinations.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}
      {sign && (
        <div className="font-semibold">
          <label htmlFor={passwordId}>{q('password')}</label>
          <SecretInput
            id={passwordId}
            autoComplete="current-password"
            required
            className={field}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      )}
      {action && editing && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          {q(onSave ? 'officeUnsaved' : 'finish')}
          {onSave && (
            <Button size="sm" disabled={disabled} onClick={onSave}>
              {q('officeSave')}
            </Button>
          )}
        </div>
      )}
      {action && (
        <Button type="submit" variant="primary" disabled={blocked}>
          {label(action)}
        </Button>
      )}
    </form>
  )
}
