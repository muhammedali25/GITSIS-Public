// ============================================================================
//  MembersModal.jsx — Proje Yürütücüsü proje üyelerini ve rollerini yönetir.
//  Roller proje bazlıdır: aynı kişi her projede başka rolle çalışabilir.
//    - Üyeler (GET /projects/:pid/members): rol, kişinin taşıdığı rollerden biriyle
//      değişir (PATCH ../members/:userId {roleKey}); üyelik sonlandırılır.
//    - Kişi ekleme: önce rol seçilir (GET /roles), yalnız o roldeki kişiler listelenir.
//      Kişiye rolü sistem yöneticisi, yönetim konsolunda verir.
//    - Rol değişince sonuç kişinin kendi satırında yazar ve 10 saniye geri alınabilir. Yetki
//      artıyorsa önce sorulur.
//    - 409 LAST_PROJECT_LEAD: projenin son Proje Yürütücüsü çıkarılamaz.
//    - 409 MEMBER_HAS_OPEN_WORK: açık işler sayılarıyla gösterilir, istenirse maddeler ve hatalar
//      başka bir üyeye devredilerek kişi çıkarılır.
//  Yetki sunucuda Proje Yürütücüsüne kilitlidir.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { IconUsers } from '../common/Icons.jsx'
import ListCard from '../common/ListCard.jsx'
import { QUIET_SELECT, TABLE, TD, TD_TOOL, TH } from '../common/pageClasses.js'
import { Badge, Button, EmptyState, Input, Select, SkeletonRows } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  listMembers,
  addMember,
  listAssignees,
  removeMember,
  updateMemberRole,
  listRoles,
  listUserDirectory,
} from '../../services/dataService.js'
import { removeProjectMember } from '../../admin/adminPlusService.js'
import {
  addedPermissions,
  groupRoles,
  roleDescription,
  roleDisplayName,
  roleErrorText,
  roleKeysOf,
} from '../../utils/roles.js'
import { PERMISSION_DEFS } from '../../utils/permissions.js'
import { formatDate } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import { windowTitle } from '../../utils/uiHeading.js'
import SearchSelect from '../common/SearchSelect.jsx'

// Kişi araması bu sayıdan uzun listelerde görünür.
const SEARCH_FROM = 8
const UNDO_MS = 10000

// Sunucunun saydığı açık işler. Yalnız maddeler ve hatalar devredilebilir.
const WORK_KEYS = [
  'documentsOwned',
  'documentTasks',
  'approvals',
  'reviews',
  'items',
  'defects',
  'changeRequests',
  'hazards',
]
const HANDED_OVER = ['items', 'defects']
const idOf = (m) => m.userId || m.id

/** Çıkarılan kişinin açık işleri: sayılar, isteğe bağlı devralan ve onay. */
function OpenWorkDialog({ project, member, work, members, roleLabel, onDone, onClose }) {
  const { t } = useLang()
  const [able, setAble] = useState(null)
  const [heir, setHeir] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = member.name || member.username
  const canHandOver = HANDED_OVER.some((k) => work[k] > 0)
  const needsItems = work.items > 0
  const byHand = WORK_KEYS.some((k) => work[k] > 0 && !HANDED_OVER.includes(k))

  useEffect(() => {
    if (!canHandOver) return undefined
    let live = true
    listAssignees(project.id)
      .then((rows) => {
        // Maddeyi yalnız okuyabilen kişi devralamaz (sunucu da reddeder).
        const ids = rows.filter((r) => !needsItems || r.assignable?.length !== 0)
        if (live) setAble(new Set(ids.map((r) => r.userId || r.id)))
      })
      .catch(() => {
        if (!live) return
        setAble(new Set())
        setError(t('member.work.loadError'))
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, canHandOver, needsItems])

  const heirs = members.filter(
    (m) => idOf(m) !== idOf(member) && m.isActive !== false && able?.has(idOf(m)),
  )
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await removeProjectMember(project.id, idOf(member), {
        confirm: true,
        ...(heir && { replacementId: heir }),
      })
      onDone(result)
    } catch (err) {
      setError(
        err.code === 'INVALID_REPLACEMENT'
          ? t('member.err.INVALID_REPLACEMENT')
          : err.message || t('member.loadError'),
      )
      setBusy(false)
    }
  }

  return (
    <ConfirmModal
      open
      title={t('member.work.title')}
      message={t('member.work.body', { name })}
      confirmLabel={t('member.work.confirm')}
      busy={busy}
      onConfirm={submit}
      onClose={onClose}
    >
      <dl
        data-testid="member-open-work"
        className="mt-3 divide-y divide-ui-line rounded-lg border border-ui-line text-sm text-ui-text"
      >
        {WORK_KEYS.filter((k) => work[k] > 0).map((k) => (
          <div key={k} className="flex justify-between gap-3 px-3 py-1.5">
            <dt>{t(`member.work.${k}`)}</dt>
            <dd className="font-semibold tabular-nums">{work[k]}</dd>
          </div>
        ))}
      </dl>
      {canHandOver && (
        <div className="mt-3">
          <label className="label" htmlFor="member-heir">
            {t('member.work.heir')}
          </label>
          <SearchSelect
            id="member-heir"
            data-testid="member-heir"
            className="input"
            value={heir}
            disabled={busy || !able}
            onChange={(e) => {
              setHeir(e.target.value)
              setError('')
            }}
          >
            <option value="">{t('member.work.noHeir')}</option>
            {heirs.map((m) => (
              <option key={idOf(m)} value={idOf(m)}>
                {`${m.name || m.username} (${roleLabel(m.roleKey, m.roleName)})`}
              </option>
            ))}
          </SearchSelect>
        </div>
      )}
      {byHand && <p className="mt-3 text-xs text-ui-text-2">{t('member.work.byHand')}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-ui-err">
          {error}
        </p>
      )}
    </ConfirmModal>
  )
}

/** Üye ve rol yönetimi içeriği (Y-7: proje ayarları sayfasında satır içi; MembersModal da bunu sarar). */
export function MembersPanel({ open = true, project, headingAs = 'h3' }) {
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
  // Rol değişikliğinin sonucu, kişinin kendi satırında: {id, error?, undoTo?}.
  const [rowResult, setRowResult] = useState(null)
  const [leaving, setLeaving] = useState(null)

  const panelRef = useRef(null)
  const noticeRef = useRef(null)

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
    setRowResult(null)
    setLeaving(null)
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id])

  const roleSelect = (id) =>
    [...(panelRef.current?.querySelectorAll('[data-member-role]') || [])].find(
      (el) => el.dataset.memberRole === id,
    )
  useEffect(() => {
    if (!rowResult || rowResult.error) return undefined
    const timer = setTimeout(() => {
      // Kaybolan düğmedeki klavye odağı aynı satırın rol seçimine geçer.
      if (document.activeElement?.dataset?.memberUndo === rowResult.id)
        roleSelect(rowResult.id)?.focus()
      setRowResult(null)
    }, UNDO_MS)
    return () => clearTimeout(timer)
  }, [rowResult])

  const peopleById = useMemo(() => new Map(directory.map((u) => [u.id, u])), [directory])
  const memberById = useMemo(() => new Map(members.map((m) => [m.userId || m.id, m])), [members])
  const holdersOf = (key) => directory.filter((u) => roleKeysOf(u).includes(key))
  const roleLabel = (key, name) =>
    roleDisplayName(key, roles.find((r) => r.key === key)?.name || name, t)

  // Eski rol yalnız taşıyan varsa görünür.
  const groups = groupRoles(roles.filter((r) => !r.legacy || holdersOf(r.key).length > 0))
  const roleOption = (r) => (
    <option key={r.key} value={r.key}>
      {t('member.roleOption', { role: roleLabel(r.key), n: holdersOf(r.key).length })}
    </option>
  )
  const newRoleDescription = roleDescription(
    roles.find((r) => r.key === newRole),
    t,
  )
  // Yalnız seçilen roldeki kişiler. Projede bu rolle bulunan düşer, başka rolle bulunan görünür kalır.
  const holders = newRole ? holdersOf(newRole) : []
  const people = holders.filter((u) => memberById.get(u.id)?.roleKey !== newRole)
  const searchable = people.length > SEARCH_FROM
  const query = searchable ? foldLoose(search).trim() : ''
  const shown = query
    ? people.filter((u) =>
        [u.name, u.username].filter(Boolean).some((v) => foldLoose(v).includes(query)),
      )
    : people
  const emptyText = !holders.length
    ? t('member.roleNobody', { role: roleLabel(newRole) })
    : !people.length
      ? t('member.roleAllAdded')
      : t('member.noMatch')

  // Yeni rolün getirdiği yetkilerin adları. Üye yönetimi yalnız Proje Yürütücüsünün işidir.
  const raisedBy = (fromKey, toKey) => {
    const permissionsOf = (key) => roles.find((r) => r.key === key)?.permissions
    const added = addedPermissions(permissionsOf(fromKey), permissionsOf(toKey))
    return PERMISSION_DEFS.filter((d) =>
      d.key === 'manage_roles' ? toKey === 'pm' : !d.hidden && added.includes(d.key),
    ).map((d) => t(d.labelKey))
  }

  const handleRoleChange = async (m, roleKey, { undo = false } = {}) => {
    const id = idOf(m)
    if (!roleKey || roleKey === m.roleKey) return
    const raised = raisedBy(m.roleKey, roleKey)
    if (raised.length) {
      const ok = await askConfirm({
        title: t('member.raiseTitle'),
        message: `${t('member.raiseBody', { name: m.name || m.username })}\n${raised
          .map((label) => `• ${label}`)
          .join('\n')}`,
        confirmLabel: t('member.raiseConfirm'),
        tone: 'primary',
      })
      if (!ok) return
    }
    setBusyId(id)
    setError('')
    setNotice('')
    setRowResult(null)
    try {
      await updateMemberRole(project.id, id, roleKey)
      await refresh()
      const canUndo = !undo && roleKeysOf(peopleById.get(id)).includes(m.roleKey)
      setRowResult({ id, ...(canUndo && { undoTo: m.roleKey }) })
    } catch (err) {
      // 409 LAST_PROJECT_LEAD dahil: kodlu hatalar i18n mesajiyla gelir.
      // Liste sunucudaki gerçek duruma döner, hata kişinin satırında kalır.
      await refresh()
      setRowResult({ id, error: roleErrorText(err, t) || t('member.loadError') })
    } finally {
      setBusyId(null)
      // Kapalıyken odağını yitiren seçim onu geri alır.
      requestAnimationFrame(() => {
        if (undo || document.activeElement === document.body) roleSelect(id)?.focus()
      })
    }
  }

  const handleAdd = async (u) => {
    if (!newRole) return
    setBusyId(u.id)
    setError('')
    setNotice('')
    setRowResult(null)
    try {
      await addMember(project.id, u.id, newRole)
      setNotice(t('member.added', { name: u.name || u.username }))
      // Kişi listeden düşünce klavye odağı rol seçiminde kalır.
      panelRef.current?.querySelector('#member-new-role')?.focus()
      await refresh()
    } catch (err) {
      await refresh()
      setError(roleErrorText(err, t) || t('member.loadError'))
    } finally {
      setBusyId(null)
    }
  }

  const afterRemove = async (m, result) => {
    setLeaving(null)
    await refresh()
    const moved = (result?.moved?.items || 0) + (result?.moved?.defects || 0)
    const left = result?.openWork?.total || 0
    setNotice(
      [
        t('member.removed', { name: m.name || m.username || idOf(m) }),
        moved > 0 && t('member.work.moved', { n: moved }),
        left > 0 && t('member.work.left', { n: left }),
      ]
        .filter(Boolean)
        .join(' '),
    )
    // Çıkarılan kişinin satırı ve düğmesi kalmadı, odak sonuca geçer.
    requestAnimationFrame(() => noticeRef.current?.focus({ preventScroll: true }))
  }

  const handleRemove = async (m) => {
    const name = m.name || m.username || m.userId
    const ok = await askConfirm({
      title: t('member.removeTitle'),
      message: t('member.removeConfirm', { name }),
      confirmLabel: t('member.removeAction'),
    })
    if (!ok) return
    setBusyId(idOf(m))
    setError('')
    setNotice('')
    setRowResult(null)
    try {
      await removeMember(project.id, idOf(m))
      await afterRemove(m)
    } catch (err) {
      if (err.code === 'MEMBER_HAS_OPEN_WORK' && err.data?.openWork)
        setLeaving({ member: m, work: err.data.openWork })
      else setError(err.message || t('member.loadError'))
    } finally {
      setBusyId(null)
    }
  }

  // Üyenin rolü yalnız taşıdığı rollerden biriyle değişir. Tek rol varsa seçim yerine düz yazı.
  const memberRole = (m) => {
    const id = m.userId || m.id
    const held = roleKeysOf(peopleById.get(id))
    const options = roles.filter((r) => r.key === m.roleKey || held.includes(r.key))
    const known = options.some((r) => r.key === m.roleKey)
    if (options.length + (known ? 0 : 1) < 2)
      return (
        <span data-testid={`member-role-${id}`}>{roleLabel(m.roleKey, m.roleName) || '-'}</span>
      )
    return (
      <Select
        aria-label={`${t('member.changeRole')}: ${m.name || m.username}`}
        data-testid={`member-role-${id}`}
        data-member-role={id}
        className={QUIET_SELECT}
        value={m.roleKey || ''}
        disabled={busyId !== null}
        onChange={(e) => handleRoleChange(m, e.target.value)}
      >
        {!known && (
          <option value={m.roleKey || ''}>{roleLabel(m.roleKey, m.roleName) || '-'}</option>
        )}
        {options.map((r) => (
          <option key={r.key} value={r.key}>
            {roleLabel(r.key)}
          </option>
        ))}
      </Select>
    )
  }

  // Sonuç rolün sağında yazar, satırın boyu değişmez.
  const roleResult = (m) => {
    const result = rowResult?.id === idOf(m) ? rowResult : null
    return (
      <div className="min-w-0 text-xs" data-testid={`member-result-${idOf(m)}`}>
        {result?.error ? (
          <span role="alert" className="text-ui-err">
            {result.error}
          </span>
        ) : (
          result && (
            <span className="flex items-center gap-2">
              <span role="status" className="text-ui-ok">
                {t('member.saved')}
              </span>
              {result.undoTo && (
                <button
                  type="button"
                  data-member-undo={idOf(m)}
                  aria-label={t('member.undoFor', { name: m.name || m.username })}
                  className="ui-focus rounded text-ui-accent-soft-fg underline"
                  onClick={() => handleRoleChange(m, result.undoTo, { undo: true })}
                >
                  {t('member.undo')}
                </button>
              )}
            </span>
          )
        )}
      </div>
    )
  }

  const joinedDate = (iso) => (iso ? formatDate(iso) : '-')

  return (
    <div data-testid="members-panel" ref={panelRef}>
      <div className="space-y-3">
        {/* Üye listesi uzunken satırdaki işlemin sonucu da görünür. */}
        {error && (
          <div
            role="alert"
            className="sticky top-2 z-10 rounded-xl border border-ui-err bg-ui-err-bg px-4 py-3 text-[13px] text-ui-err"
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            ref={noticeRef}
            role="status"
            tabIndex={-1}
            className="ui-focus sticky top-2 z-10 rounded-xl border border-ui-ok bg-ui-ok-bg px-4 py-3 text-[13px] text-ui-ok"
          >
            {notice}
          </div>
        )}

        <ListCard
          id="members-h"
          as={headingAs}
          title={t('member.members')}
          count={members.length > 0 ? members.length : null}
        >
          {loading && members.length === 0 ? (
            <SkeletonRows rows={5} label={t('app.loading')} />
          ) : members.length === 0 ? (
            <EmptyState icon={<IconUsers size={32} />} title={t('member.noMembers')} />
          ) : (
            <div className="relative overflow-x-auto">
              <table className={TABLE}>
                <thead className="border-b border-ui-line text-xs">
                  <tr className="h-9">
                    <th scope="col" className={`w-2/5 ${TH}`}>
                      {t('member.user')}
                    </th>
                    <th scope="col" className={`w-2/5 ${TH}`}>
                      {t('member.role')}
                    </th>
                    <th scope="col" className={TH}>
                      {t('member.joined')}
                    </th>
                    <td />
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {members.map((m) => (
                    <tr key={idOf(m)}>
                      <td className={TD}>
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="font-semibold text-ui-text">{m.name || '-'}</span>
                          <span className="text-xs text-ui-text-3">@{m.username}</span>
                          {m.isActive === false && <Badge>{t('member.inactive')}</Badge>}
                        </span>
                      </td>
                      <td className={TD_TOOL}>
                        <div className="flex min-h-8 flex-wrap items-center gap-x-3">
                          {memberRole(m)}
                          {roleResult(m)}
                        </div>
                      </td>
                      <td className={`whitespace-nowrap tabular-nums ${TD}`}>
                        {joinedDate(m.joinedAt)}
                      </td>
                      <td className={`text-right ${TD_TOOL}`}>
                        <Button
                          variant="ghost"
                          onClick={() => handleRemove(m)}
                          disabled={busyId === idOf(m)}
                          aria-label={`${t('member.remove')}: ${m.name || m.username}`}
                          className="-mr-[13px] hover:!text-ui-err"
                        >
                          {t('member.remove')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ListCard>

        <ListCard
          id="members-add-h"
          as={headingAs}
          title={windowTitle(t('member.addUser'))}
          tools={
            <>
              {newRole && searchable && (
                <Input
                  type="search"
                  className="!w-56"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  data-ot-arama=""
                  placeholder={t('member.searchPh')}
                  aria-label={t('member.searchPh')}
                />
              )}
              <label className="sr-only" htmlFor="member-new-role">
                {t('member.addRole')}
              </label>
              <Select
                id="member-new-role"
                data-testid="member-new-role"
                className="!w-64"
                value={newRole}
                aria-describedby={newRoleDescription ? 'member-new-role-desc' : undefined}
                onChange={(e) => {
                  setNewRole(e.target.value)
                  setSearch('')
                  setNotice('')
                }}
              >
                <option value="">{t('member.pickRole')}</option>
                {groups.length > 1
                  ? groups.map((g) => (
                      <optgroup key={g.key} label={t(`role.group.${g.key}`)}>
                        {g.roles.map(roleOption)}
                      </optgroup>
                    ))
                  : groups[0]?.roles.map(roleOption)}
              </Select>
            </>
          }
        >
          {newRole && (
            <div className="divide-y divide-ui-line text-[13px] text-ui-text-2">
              {newRoleDescription && (
                <p id="member-new-role-desc" className="px-4 py-3">
                  {newRoleDescription}
                </p>
              )}
              {shown.length === 0 ? (
                <p role="status" data-testid="member-add-empty" className="px-4 py-3">
                  {emptyText}
                </p>
              ) : (
                <ul
                  className="max-h-[22rem] divide-y divide-ui-line overflow-y-auto"
                  aria-label={roleLabel(newRole)}
                  data-testid="member-add-list"
                >
                  {shown.map((u) => {
                    const member = memberById.get(u.id)
                    return (
                      <li
                        key={u.id}
                        className="flex min-h-11 items-center justify-between gap-6 px-4 py-1.5"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                          <span className="font-semibold text-ui-text">{u.name || '-'}</span>
                          <span className="text-xs text-ui-text-3">@{u.username}</span>
                        </span>
                        {member ? (
                          <span className="text-right">
                            {t('member.inProjectAs', {
                              role: roleLabel(member.roleKey, member.roleName),
                            })}
                          </span>
                        ) : (
                          <Button
                            variant="ghost"
                            onClick={() => handleAdd(u)}
                            disabled={busyId !== null}
                            aria-label={`${t('member.add')}: ${u.name || u.username}`}
                            className="-mr-[13px]"
                          >
                            {t('member.add')}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </ListCard>
      </div>
      {confirmDialog}
      {leaving && (
        <OpenWorkDialog
          project={project}
          member={leaving.member}
          work={leaving.work}
          members={members}
          roleLabel={roleLabel}
          onDone={(result) => afterRemove(leaving.member, result)}
          onClose={() => setLeaving(null)}
        />
      )}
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
