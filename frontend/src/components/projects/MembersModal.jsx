// ============================================================================
//  MembersModal.jsx — Issue #103 + Faz 0: PROJE YONETICISI proje uyeliklerini
//  ve ROLLERINI yonetir. Roller proje bazlidir: ayni kisi bir projede proje
//  yoneticisi, baskasinda sistem muhendisi olabilir.
//    - Mevcut uyeler (GET /projects/:pid/members): rol secici ile rol degistirme
//      (PATCH ../members/:userId {roleKey}) ve cikarma.
//    - Uye ekleme: kullanici dizininden arama + ZORUNLU rol secimi (GET /roles).
//    - 409 LAST_PROJECT_LEAD: son proje yoneticisi cikarilamaz/dusurulemez;
//      mesaj apiClient'ta i18n'e cevrilir.
//  Yetki backend'te proje yoneticisine kilitlidir.
// ============================================================================
import { useEffect, useState, useMemo } from 'react'
import Modal from '../common/Modal.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { IconSearch, IconPlus, IconTrash } from '../common/Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  listMembers,
  addMember,
  removeMember,
  updateMemberRole,
  listRoles,
  listUserDirectory,
} from '../../services/dataService.js'
import { projectDutyName, roleDescription } from '../../utils/roles.js'
import { formatDate } from '../../utils/format.js'

/** Üye ve rol yönetimi içeriği (Y-7: proje ayarları sayfasında satır içi; MembersModal da bunu sarar). */
export function MembersPanel({ open = true, project }) {
  const { t } = useLang()
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const [members, setMembers] = useState([])
  const [directory, setDirectory] = useState([])
  const [roles, setRoles] = useState([])
  const [newRole, setNewRole] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)

  const refresh = async () => {
    if (!project) return
    setLoading(true)
    setError('')
    try {
      const [m, d, r] = await Promise.all([
        listMembers(project.id),
        listUserDirectory(),
        listRoles().catch(() => null),
      ])
      setMembers(m)
      setDirectory(d)
      if (Array.isArray(r)) setRoles(r)
      else setError(t('member.rolesLoadError'))
    } catch (err) {
      setError(err.message || t('member.loadError'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open || !project) return
    setSearch('')
    setNotice('')
    setNewRole('')
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id])

  const memberIds = useMemo(() => new Set(members.map((m) => m.userId || m.id)), [members])
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rows = directory.filter((u) => !memberIds.has(u.id))
    if (!q) return rows
    return rows.filter((u) =>
      [u.name, u.username].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)),
    )
  }, [directory, memberIds, search])

  // V4 (sahip kararı 5): proje bağlamında görev adı ('pm' = Proje Yürütücüsü). Sunucu görevli
  // listesini önce ve karardaki sırayla verir (`duty`); diğer roller ayrı grupta kalır.
  const dutyNameOf = (key) => roles.find((r) => r.key === key)?.dutyName
  const roleLabel = (key, name) => projectDutyName(key, name, t, dutyNameOf(key))
  const roleOption = (r) => (
    <option key={r.key} value={r.key}>
      {roleLabel(r.key, r.name)}
    </option>
  )
  const duties = roles.filter((r) => r.duty)
  const newRoleDescription = roleDescription(
    roles.find((r) => r.key === newRole),
    t,
  )
  const otherRoles = roles.filter((r) => !r.duty)
  const roleOptions = duties.length ? (
    <>
      <optgroup label={t('member.roleGroup.duties')}>{duties.map(roleOption)}</optgroup>
      {otherRoles.length > 0 && (
        <optgroup label={t('member.roleGroup.other')}>{otherRoles.map(roleOption)}</optgroup>
      )}
    </>
  ) : (
    roles.map(roleOption)
  )

  const handleRoleChange = async (m, roleKey) => {
    const id = m.userId || m.id
    if (!roleKey || roleKey === m.roleKey) return
    setBusyId(id)
    setError('')
    setNotice('')
    try {
      await updateMemberRole(project.id, id, roleKey)
      setNotice(t('member.roleChanged', { name: m.name || m.username }))
      await refresh()
    } catch (err) {
      // 409 LAST_PROJECT_LEAD dahil: kodlu hatalar i18n mesajiyla gelir.
      // Listeyi sunucudaki gercek duruma dondur, SONRA hatayi goster (refresh hatayi siler).
      await refresh()
      setError(err.message || t('member.loadError'))
    } finally {
      setBusyId(null)
    }
  }

  const handleAdd = async (u) => {
    if (!newRole) return
    setBusyId(u.id)
    setError('')
    setNotice('')
    try {
      await addMember(project.id, u.id, newRole)
      await refresh()
    } catch (err) {
      setError(err.message || t('member.loadError'))
    } finally {
      setBusyId(null)
    }
  }

  const handleRemove = async (m) => {
    const name = m.name || m.username || m.userId
    const ok = await askConfirm({
      title: t('member.removeTitle'),
      message: t('member.removeConfirm', { name }),
      confirmLabel: t('member.removeAction'),
    })
    if (!ok) return
    setBusyId(m.userId || m.id)
    setError('')
    setNotice('')
    try {
      await removeMember(project.id, m.userId || m.id)
      await refresh()
    } catch (err) {
      setError(err.message || t('member.loadError'))
    } finally {
      setBusyId(null)
    }
  }

  const joinedDate = (iso) => (iso ? formatDate(iso) : '-')

  return (
    <div data-testid="members-panel">
      <div className="space-y-5">
        {error && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            {notice}
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('member.members')}
            </h4>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              {members.length}
            </span>
          </div>
          {loading && members.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-slate-400">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
            </div>
          ) : members.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-sm text-slate-400 dark:border-slate-700">
              {t('member.noMembers')}
            </p>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400 dark:bg-slate-900/60">
                  <tr>
                    <th className="px-3 py-2 font-semibold">{t('member.user')}</th>
                    <th className="px-3 py-2 font-semibold">{t('member.role')}</th>
                    <th className="px-3 py-2 font-semibold">{t('member.joined')}</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {members.map((m) => (
                    <tr key={m.userId || m.id} className="text-slate-700 dark:text-slate-200">
                      <td className="px-3 py-2">
                        <div className="font-semibold">{m.name || '-'}</div>
                        <div className="text-xs text-slate-400">
                          @{m.username}
                          {m.isActive === false && (
                            <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                              {t('member.inactive')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs font-semibold">
                        <select
                          aria-label={`${t('member.changeRole')}: ${m.name || m.username}`}
                          data-testid={`member-role-${m.userId || m.id}`}
                          className="input !w-auto !py-1 text-xs"
                          value={m.roleKey || ''}
                          disabled={busyId === (m.userId || m.id) || roles.length === 0}
                          onChange={(e) => handleRoleChange(m, e.target.value)}
                        >
                          {!roles.some((r) => r.key === m.roleKey) && (
                            <option value={m.roleKey || ''}>
                              {roleLabel(m.roleKey, m.roleName) || '-'}
                            </option>
                          )}
                          {roleOptions}
                        </select>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-400">{joinedDate(m.joinedAt)}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemove(m)}
                          disabled={busyId === (m.userId || m.id)}
                          className="btn-ghost !px-2 !py-1 text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title={t('member.remove')}
                        >
                          <IconTrash size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('member.addUser')}
            </h4>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              {candidates.length}
            </span>
          </div>
          <div className="mb-3">
            <label className="label" htmlFor="member-new-role">
              {t('member.addRole')}
            </label>
            <select
              id="member-new-role"
              data-testid="member-new-role"
              className="input"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
            >
              <option value="">{t('member.pickRole')}</option>
              {roleOptions}
            </select>
            {newRoleDescription && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {newRoleDescription}
              </p>
            )}
          </div>
          <div className="relative mb-3">
            <IconSearch
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              className="input !pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('member.searchPh')}
              aria-label={t('member.searchPh')}
            />
          </div>
          {candidates.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 py-4 text-center text-sm text-slate-400 dark:border-slate-700">
              {t('member.noCandidates')}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
              {candidates.map((u) => (
                <li
                  key={u.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {u.name || '-'}
                    </div>
                    <div className="truncate text-xs text-slate-400">@{u.username}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAdd(u)}
                    disabled={busyId === u.id || !newRole}
                    title={newRole ? undefined : t('member.pickRole')}
                    className="btn-secondary !px-2.5 !py-1.5 text-xs disabled:opacity-50"
                  >
                    <IconPlus size={14} /> {t('member.add')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {confirmDialog}
    </div>
  )
}

export default function MembersModal({ open, project, onClose }) {
  const { t } = useLang()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('member.title')}
      subtitle={project ? `${project.name} — ${t('member.subtitle')}` : t('member.subtitle')}
      footer={
        <button type="button" onClick={onClose} className="btn-primary">
          {t('common.close')}
        </button>
      }
    >
      <MembersPanel open={open} project={project} />
    </Modal>
  )
}
