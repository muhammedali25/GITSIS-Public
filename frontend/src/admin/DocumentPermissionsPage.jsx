import { useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import * as api from '../services/apiClient.js'
import { listAdminProjects } from '../services/adminService.js'
import { documentApprovalErrorText } from '../utils/errors.js'
import { formatDateTime } from '../utils/format.js'
import Modal from '../components/common/Modal.jsx'
import {
  payloadOf,
  selectionOf,
  sameSelection,
} from '../components/approval/DocumentPermissions.jsx'

const directory = (pid) => `/admin/document-permissions/${encodeURIComponent(pid)}/spec-documents`

// Each selector is keyed by its parent scope. Ignore completions after it unmounts.
function useOptions(path) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let active = true
    const request = path ? api.get(path) : listAdminProjects()
    request.then(
      (rows) => {
        if (active) setData(rows)
      },
      (err) => {
        if (active) setError(err)
      },
    )
    return () => {
      active = false
    }
  }, [path])
  return { data, error }
}

function LoadState({ error }) {
  const { t } = useLang()
  return error ? (
    <p role="alert">{documentApprovalErrorText(error, t, error.message)}</p>
  ) : (
    <p role="status">{t('bo.panel.loading')}</p>
  )
}

function Grants({ initial, basePath, archived, doc, onClose }) {
  const { t } = useLang()
  const [data, setData] = useState(initial)
  const base = selectionOf(data)
  const [selection, setSelection] = useState(base)
  const [owner, setOwner] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [revoked, setRevoked] = useState(false)
  const dirty = !sameSelection(selection, base)
  const people = new Map(data.candidates.map((c) => [c.id, { ...c, eligible: true }]))
  for (const entry of [...data.approvers, ...data.editors]) {
    if (!people.has(entry.userId))
      people.set(entry.userId, { id: entry.userId, name: entry.name, eligible: false })
  }
  function toggle(id, field, checked) {
    setSelection((prev) => ({ ...prev, [id]: { ...prev[id], [field]: checked } }))
  }
  async function save(kind) {
    setBusy(true)
    setError(null)
    try {
      if (kind === 'owner') {
        await api.put(`${basePath}/owner`, { ownerId: owner })
        setOwner('')
      } else {
        await api.put(`${basePath}/participants`, payloadOf(selection))
        onClose()
        return
      }
      const fresh = await api.get(`${basePath}/participants`)
      setData(fresh)
      setSelection(selectionOf(fresh))
    } catch (err) {
      if ([401, 403, 404].includes(err.status) || err.code === 'PROJECT_ARCHIVED') setRevoked(true)
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      persistent
      dirty={!revoked && (dirty || Boolean(owner))}
      title={t('bo.perm.title')}
      subtitle={`${doc.code} — ${doc.title}`}
      onClose={busy ? () => {} : onClose}
    >
      {error && <LoadState error={error} />}
      {!revoked && (
        <div className="space-y-4">
          <p>{t('bo.panel.owner', { name: data.ownerName || '—' })}</p>
          <p className="text-xs text-ui-text-2">{t('bo.perm.ownerOnly')}</p>
          {!archived && (
            <div className="flex items-end gap-2">
              <label className="flex-1">
                {t('bo.perm.transferTo')}
                <select
                  className="input"
                  value={owner}
                  disabled={busy || dirty}
                  onChange={(e) => setOwner(e.target.value)}
                >
                  <option value="">—</option>
                  {data.candidates
                    .filter(
                      (c) =>
                        c.id !== data.ownerId && !(data.requireFourEyes && base[c.id]?.approve),
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="btn-secondary"
                disabled={!owner || busy || dirty}
                onClick={() => save('owner')}
              >
                {t('bo.perm.transferConfirm')}
              </button>
            </div>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className="text-left">
                  {t('bo.perm.member')}
                </th>
                <th scope="col">{t('bo.perm.approves')}</th>
              </tr>
            </thead>
            <tbody>
              {[...people.values()].map((person) => (
                <tr key={person.id} className="border-t border-ui-line">
                  <th scope="row" className="py-1 text-left font-normal">
                    {person.name}
                  </th>
                  <td className="text-center">
                    <input
                      type="checkbox"
                      aria-label={t('bo.perm.approvesFor', { name: person.name })}
                      checked={Boolean(selection[person.id]?.approve)}
                      disabled={
                        archived ||
                        busy ||
                        Boolean(owner) ||
                        (person.id === data.ownerId && data.requireFourEyes) ||
                        (!person.eligible && !selection[person.id]?.approve)
                      }
                      onChange={(e) => toggle(person.id, 'approve', e.target.checked)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {doc.roundOpen &&
            ['removed', 'added'].map((change) => {
              const names = [...people.values()]
                .filter((p) =>
                  change === 'removed'
                    ? base[p.id]?.approve && !selection[p.id]?.approve
                    : !base[p.id]?.approve && selection[p.id]?.approve,
                )
                .map((p) => p.name)
              return names.length ? (
                <p key={change}>{t(`bo.perm.impact.${change}`, { names: names.join(', ') })}</p>
              ) : null
            })}
          {!archived && (
            <button
              className="btn-primary"
              disabled={!dirty || busy || Boolean(owner)}
              onClick={() => save('participants')}
            >
              {t('bo.perm.save')}
            </button>
          )}
        </div>
      )}
    </Modal>
  )
}

function Permissions({ project, doc, onClose }) {
  const { t } = useLang()
  const basePath = `${directory(project.id)}/${encodeURIComponent(doc.id)}`
  const { data, error } = useOptions(`${basePath}/participants`)
  if (!data)
    return (
      <Modal open onClose={onClose} title={t('bo.perm.title')}>
        <LoadState error={error} />
      </Modal>
    )
  return (
    <Grants
      initial={data}
      basePath={basePath}
      archived={Boolean(project.archivedAt)}
      doc={doc}
      onClose={onClose}
    />
  )
}

function Documents({ project }) {
  const { t } = useLang()
  const { data, error } = useOptions(directory(project.id))
  const [doc, setDoc] = useState(null)
  if (!data) return <LoadState error={error} />
  return (
    <section className="space-y-2">
      {project.archivedAt && (
        <p>{t('adp.archive.banner', { at: formatDateTime(project.archivedAt) })}</p>
      )}
      <h2 className="font-semibold">{t('spec.group.documents')}</h2>
      {!data.length && <p>{t('spec.empty.title')}</p>}
      <ul className="divide-y divide-ui-line">
        {data.map((d) => (
          <li key={d.id}>
            <button className="btn-ghost w-full !justify-start" onClick={() => setDoc(d)}>
              {d.code} — {d.title}
            </button>
          </li>
        ))}
      </ul>
      {doc && <Permissions key={doc.id} project={project} doc={doc} onClose={() => setDoc(null)} />}
    </section>
  )
}

export default function DocumentPermissionsPage() {
  const { t } = useLang()
  const { data, error } = useOptions(null)
  const [id, setId] = useState('')
  if (!data) return <LoadState error={error} />
  if (!data.length) return <p>{t('admin.leads.empty')}</p>
  const project = data.find((p) => p.id === id)
  return (
    <div className="card max-w-3xl space-y-4 p-4">
      <label className="block max-w-md">
        {t('admin.project')}
        <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">—</option>
          {data.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {project && <Documents key={id} project={project} />}
    </div>
  )
}
