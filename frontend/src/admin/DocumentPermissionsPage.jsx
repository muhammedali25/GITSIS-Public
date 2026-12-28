import { useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import * as api from '../services/apiClient.js'
import { listAdminProjects } from '../services/adminService.js'
import { documentApprovalErrorText } from '../utils/errors.js'
import { formatDateTime } from '../utils/format.js'
import { foldLoose } from '../utils/search.js'
import { ADMIN_ICONS } from '../components/common/actionIcons.js'
import { Badge, Button, EmptyState, SearchInput, Select } from '../components/ui/index.js'
import Modal from '../components/common/Modal.jsx'
import { AdminCount, AdminList, AdminLoading, AdminNote } from './AdminParts.jsx'
import {
  payloadOf,
  selectionOf,
  sameSelection,
} from '../components/approval/DocumentPermissions.jsx'

const directory = (pid) => `/admin/document-permissions/${encodeURIComponent(pid)}/spec-documents`

// `path` null iken proje listesi, undefined iken hiçbir şey istenmez. Başka adrese ait ya da geç
// gelen yanıt gösterilmez.
function useOptions(path) {
  const [state, setState] = useState({})
  useEffect(() => {
    if (path === undefined) return
    let active = true
    const request = path ? api.get(path) : listAdminProjects()
    request.then(
      (data) => active && setState({ path, data }),
      (error) => active && setState({ path, error }),
    )
    return () => {
      active = false
    }
  }, [path])
  return state.path === path ? state : {}
}

function LoadState({ error, inline = false }) {
  const { t } = useLang()
  return error ? (
    <AdminNote tone="err" inline={inline} role="alert">
      {documentApprovalErrorText(error, t, error.message)}
    </AdminNote>
  ) : (
    <AdminLoading text={t('bo.panel.loading')} />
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
      {error && <LoadState error={error} inline />}
      {!revoked && (
        <div className="space-y-4">
          <div className="space-y-1 text-[13px] text-ui-text-2">
            <p className="text-ui-text">{t('bo.panel.owner', { name: data.ownerName || '—' })}</p>
            <p>{t('bo.perm.ownerOnly')}</p>
          </div>
          {!archived && (
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1 text-xs font-semibold text-ui-text-2">
                {t('bo.perm.transferTo')}
                <Select
                  className="mt-1 font-normal"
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
                </Select>
              </label>
              <Button disabled={!owner || busy || dirty} onClick={() => save('owner')}>
                {t('bo.perm.transferConfirm')}
              </Button>
            </div>
          )}
          <table className="w-full text-[13px] text-ui-text">
            <thead className="text-ui-text-2">
              <tr className="h-9">
                <th scope="col" className="text-left font-semibold">
                  {t('bo.perm.member')}
                </th>
                <th scope="col" className="w-24 text-center font-semibold">
                  {t('bo.perm.approves')}
                </th>
              </tr>
            </thead>
            <tbody>
              {[...people.values()].map((person) => (
                <tr key={person.id} className="h-10 border-t border-ui-line">
                  <th scope="row" className="text-left font-normal">
                    {person.name}
                  </th>
                  <td>
                    <input
                      type="checkbox"
                      className="ui-focus block h-4 w-4 accent-brand-600"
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
                <p key={change} className="text-[13px] text-ui-text-2">
                  {t(`bo.perm.impact.${change}`, { names: names.join(', ') })}
                </p>
              ) : null
            })}
          {!archived && (
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={!dirty || busy || Boolean(owner)}
                onClick={() => save('participants')}
              >
                {t('bo.perm.save')}
              </Button>
            </div>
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
        <LoadState error={error} inline />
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

export default function DocumentPermissionsPage() {
  const { t, lang } = useLang()
  const { data: projects, error } = useOptions(null)
  const [id, setId] = useState('')
  const project = projects?.find((p) => p.id === id)
  const { data, error: docsError } = useOptions(project ? directory(project.id) : undefined)
  const [doc, setDoc] = useState(null)
  const [query, setQuery] = useState('')
  const [round, setRound] = useState('all')
  if (!projects) return <LoadState error={error} />
  const pick = (value) => {
    setId(value)
    setDoc(null)
    setQuery('')
    setRound('all')
  }
  const en = lang === 'en'
  const needle = foldLoose(query.trim())
  const visible = (data || []).filter((d) => {
    if (round !== 'all' && d.roundOpen !== (round === 'open')) return false
    return !needle || foldLoose([d.code, d.title].join(' ')).includes(needle)
  })
  const Icon = ADMIN_ICONS.documentPermissions
  const empty = !projects.length
    ? { icon: <Icon size={32} />, title: t('admin.leads.empty') }
    : !project
      ? { icon: <Icon size={32} />, title: t('adp.docs.pick'), hint: t('adp.docs.pickHint') }
      : data && !data.length
        ? { illustration: 'doc', title: t('spec.empty.title') }
        : null
  return (
    <div className="gx-admin-page">
      <AdminCount
        unit="adp.count.docs"
        shown={visible.length}
        total={data?.length || 0}
        data-testid="admin-docs-results"
      />
      {projects.length > 0 && (
        <div className="grid shrink-0 grid-cols-1 gap-2 md:grid-cols-[18rem_minmax(0,1fr)_14rem]">
          <Select aria-label={t('admin.project')} value={id} onChange={(e) => pick(e.target.value)}>
            <option value="">{t('adp.docs.pick')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <SearchInput
            data-testid="admin-docs-search"
            aria-label={t('nav2.docsw.search')}
            placeholder={t('nav2.docsw.search')}
            disabled={!data?.length}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select
            data-testid="admin-docs-round"
            aria-label={t('adp.docs.round')}
            disabled={!data?.length}
            value={round}
            onChange={(e) => setRound(e.target.value)}
          >
            <option value="all">{en ? 'All documents' : 'Tüm dokümanlar'}</option>
            <option value="open">{en ? 'Open approval round' : 'Açık onay turu var'}</option>
            <option value="none">{en ? 'No open approval round' : 'Açık onay turu yok'}</option>
          </Select>
        </div>
      )}
      {project?.archivedAt && (
        <AdminNote tone="info">
          {t('adp.archive.banner', { at: formatDateTime(project.archivedAt) })}
        </AdminNote>
      )}
      {empty ? (
        <div className="card flex flex-1 items-center justify-center">
          <EmptyState {...empty} />
        </div>
      ) : !data ? (
        <LoadState error={docsError} />
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptyState
            illustration="search"
            title={t('adp.docs.noMatch')}
            action={
              <Button
                data-testid="admin-docs-clear"
                onClick={() => {
                  setQuery('')
                  setRound('all')
                }}
              >
                {t('docHistory.clear')}
              </Button>
            }
          />
        </div>
      ) : (
        <AdminList>
          <table className="gx-admin-table">
            <caption className="sr-only">{t('spec.group.documents')}</caption>
            <thead>
              <tr>
                <th scope="col" className="w-60">
                  {t('adp.docs.code')}
                </th>
                <th scope="col">{t('adp.docs.title')}</th>
                <th scope="col" className="w-40">
                  {t('adp.docs.round')}
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <tr key={d.id} className="cursor-pointer" onClick={() => setDoc(d)}>
                  <td className="text-ui-text-2">{d.code}</td>
                  <td>
                    <button
                      type="button"
                      className="ui-focus rounded text-left text-ui-text hover:underline"
                      aria-label={`${d.code} — ${d.title}`}
                      aria-haspopup="dialog"
                    >
                      {d.title}
                    </button>
                  </td>
                  <td className="text-ui-text-2">
                    {d.roundOpen ? <Badge tone="info">{t('adp.docs.roundOpen')}</Badge> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdminList>
      )}
      {doc && project && (
        <Permissions key={doc.id} project={project} doc={doc} onClose={() => setDoc(null)} />
      )}
    </div>
  )
}
