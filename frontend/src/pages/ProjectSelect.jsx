import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
// ============================================================================
//  ProjectSelect.jsx  —  Proje Secim / Yonetim ekrani.
//  Girisin ardindan dogrudan Dashboard yerine bu ekran gelir. Iki bolum:
//    - Kayitli Projeler  : DB'den gelen projeler (tiklaninca o projenin
//      kapsaminda calisma alanina girilir).
//    - Proje Olustur     : ad + kod oneki yeter (Enter ile kaydet); kimlik
//      onekleri ve aciklama kapali "Gelismis" bolumundedir. Belge haritasi: hazir belge seti /
//      belge adi secimi YOKTUR; proje belgesiz baslar, belgeler ad + kisa kodla kurulur.
//  Her proje kendi ID kapsaminda izole veri tutar.
// ============================================================================
import { useCrossProjectWork } from '../hooks/useCrossProjectWork.js'
import { useEffect, useRef, useState } from 'react'
import { useProject } from '../context/ProjectContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import BrandName from '../components/common/BrandName.jsx'
import Logo from '../components/common/Logo.jsx'
import Modal from '../components/common/Modal.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import ProjectDeleteDialog from '../admin/ProjectDeleteDialog.jsx'
import DeletedProjectsModal from '../components/common/DeletedProjectsModal.jsx'
import { suggestProjectPrefix } from '../services/dataService.js'
import { listDocumentProfiles } from '../services/chainService.js'
import { useProjectVisitBadges } from '../components/visits/useProjectVisitBadges.js'
import { roleDisplayName } from '../utils/roles.js'
import { errorText } from '../utils/errors.js'
import { canViewProjectDeletions, isSystemAdmin } from '../utils/capabilities.js'
import {
  IconPlus,
  IconTrash,
  IconChevron,
  IconUsers,
  IconHistory,
  IconSettings,
  IconCopy,
  IconLock,
  IconUnlock,
  IconMore,
} from '../components/common/Icons.jsx'
import { Button, Input } from '../components/ui/index.js'
import CreationField from '../components/creation/CreationField.jsx'
import MembersModal from '../components/projects/MembersModal.jsx'
import CloneProjectModal from '../admin/CloneProjectModal.jsx'
import { archiveProject, unarchiveProject, plusErrorText } from '../admin/adminPlusService.js'
import { useConfirm } from '../hooks/useDialogs.jsx'
import '../styles/admin-plus.css'
import '../styles/motion-shell.css'

// "Proje ayrıntıları" içindeki alanlara ait sunucu hataları: bölüm açılır ki ilgili alan görünsün.
const DETAIL_ERROR_CODES = [
  'INVALID_PROFILE',
  'INVALID_PREFIX',
  'DUPLICATE_PREFIX',
  'UNKNOWN_ITEM_TYPE',
]
// Veri modeli (madde tipleri / bağ kuralları) her yeni projede genel sistem mühendisliği modelidir;
// önek listesi bu modelden gelir. Profil artık kullanıcıya sorulmaz ve gönderilmez.
const DATA_MODEL_PROFILE = 'general'

function CreateModal({ open, onClose }) {
  const { createProject, openProject } = useProject()
  const { t, lang } = useLang()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  // Elle girilen önek, proje adından gelen öneriye göre önceliklidir.
  const [codePrefix, setCodePrefix] = useState('')
  const prefixTouched = useRef(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  // Veri modeli profili yalnız madde tipi kimlik öneklerini listelemek için okunur (sunucu varsayılanı aynı).
  const [profiles, setProfiles] = useState([])
  // Madde tipi kimlik önekleri: veri modelinin tipleri varsayılanlarıyla gelir; burada değiştirilen
  // değer yalnız varsayılandan farklıysa gönderilir. Kimlikler sonradan değişmediği için baştan sorulur.
  const [typePrefixes, setTypePrefixes] = useState({})
  const profileTypes = (profiles.find((p) => p.key === DATA_MODEL_PROFILE)?.itemTypes || []).filter(
    (x) => x.prefix,
  )
  const prefixOf = (x) => (typePrefixes[x.key] ?? x.prefix).trim().toUpperCase()
  const prefixCounts = profileTypes.reduce(
    (m, x) => m.set(prefixOf(x), (m.get(prefixOf(x)) || 0) + 1),
    new Map(),
  )
  const prefixBad = (x) =>
    !/^[A-ZÇĞİÖŞÜ0-9][A-ZÇĞİÖŞÜ0-9-]{0,11}$/u.test(prefixOf(x)) || prefixCounts.get(prefixOf(x)) > 1
  const exampleType = profileTypes.find((x) => x.prefix === 'USR') || profileTypes[0]
  const examplePrefix = exampleType ? prefixOf(exampleType) || exampleType.prefix : 'USR'

  useEffect(() => {
    if (!open) return undefined
    let alive = true
    listDocumentProfiles()
      .then((r) => alive && setProfiles(Array.isArray(r) ? r : []))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [open])

  useEffect(() => {
    if (!open || prefixTouched.current) return undefined
    const q = name.trim()
    if (!q) return undefined
    let alive = true
    const timer = setTimeout(() => {
      suggestProjectPrefix(q)
        .then((res) => {
          const value = res?.suggestion
          if (!alive || !value || prefixTouched.current) return
          setCodePrefix(value)
        })
        .catch(() => {})
    }, 350)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [name, open])

  const submit = async (e) => {
    e.preventDefault()
    if (saving) return
    if (!name.trim()) return setError(t('proj.nameRequired'))
    if (!codePrefix.trim()) return setError(t('proj.prefixRequired'))
    if (profileTypes.some(prefixBad)) {
      setDetailsOpen(true)
      return setError(t('proj.typePrefix.invalid'))
    }
    const overrides = Object.fromEntries(
      profileTypes.filter((x) => prefixOf(x) !== x.prefix).map((x) => [x.key, prefixOf(x)]),
    )
    setSaving(true)
    setError('')
    try {
      const base = [name.trim(), description.trim(), codePrefix.trim()]
      // Belge profili ve şablon gönderilmez; belgeler proje içinde oluşturulur.
      const prefixArg = Object.keys(overrides).length ? overrides : undefined
      const created = prefixArg
        ? await createProject(...base, undefined, undefined, prefixArg)
        : await createProject(...base)
      setTypePrefixes({})
      setName('')
      setDescription('')
      setCodePrefix('')
      prefixTouched.current = false
      setDetailsOpen(false)
      onClose()
      // Yeni proje doğrudan boş belge haritasında açılır; "Aç" tıklaması gerekmez.
      if (created?.id) openProject(created.id)
    } catch (err) {
      if (DETAIL_ERROR_CODES.includes(err?.code)) setDetailsOpen(true)
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title={t('creation.project')}
      maxWidth="max-w-lg"
      persistent
      footer={
        <>
          <Button type="submit" form="proj-form" variant="primary" loading={saving}>
            {t('proj.create')}
          </Button>
          <Button onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form id="proj-form" onSubmit={submit} className="space-y-3">
        {error && (
          <div role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err">
            {error}
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="proj-name">
            {t('creation.projectName')}
          </label>
          <Input
            id="proj-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!prefixTouched.current) setCodePrefix('')
            }}
            placeholder={t('proj.namePh')}
            required
            disabled={saving}
          />
        </div>
        <div>
          <CreationField label={t('creation.prefix')} help={t('creation.prefixHelp')}>
            <Input
              id="proj-code-prefix"
              className="font-mono"
              value={codePrefix}
              onChange={(e) => {
                prefixTouched.current = true
                setCodePrefix(e.target.value)
              }}
              placeholder={t('proj.prefixPh')}
              maxLength={40}
              required
              disabled={saving}
              aria-describedby="proj-code-prefix-hint"
            />
          </CreationField>
          <p
            id="proj-code-prefix-hint"
            aria-live="polite"
            aria-atomic="true"
            className="mt-1.5 text-xs text-ui-text-2"
          >
            {t('creation.example')}{' '}
            <code className="font-semibold text-ui-text [overflow-wrap:anywhere]">
              {codePrefix.trim() || (lang === 'en' ? 'PRJ-01' : 'PRJ-01')}-{examplePrefix}-001
            </code>
          </p>
        </div>
        <details
          data-testid="proj-details"
          open={detailsOpen}
          onToggle={(e) => setDetailsOpen(e.currentTarget.open)}
        >
          <summary className="ui-focus cursor-pointer rounded-md py-1 text-[13px] font-semibold text-ui-text-2">
            <IconSettings size={14} className="mr-1.5 inline-block align-[-2px]" />
            {t('proj.details')}
          </summary>
          <div className="mt-2 space-y-3">
            {profileTypes.length > 0 && (
              <fieldset data-testid="type-prefixes" disabled={saving}>
                <legend className="label">{t('proj.typePrefix.title')}</legend>
                <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  {profileTypes.map((x) => (
                    <label
                      key={x.key}
                      className="flex min-w-0 flex-col gap-1 text-xs text-ui-text-2"
                    >
                      <span className="[overflow-wrap:anywhere]">
                        {lang === 'en' ? x.nameEn : x.nameTr}
                      </span>
                      <Input
                        className={`mt-auto font-mono uppercase ${prefixBad(x) ? '!border-ui-err' : ''}`}
                        value={typePrefixes[x.key] ?? x.prefix}
                        maxLength={12}
                        aria-invalid={prefixBad(x) || undefined}
                        data-testid={`type-prefix-${x.key}`}
                        onChange={(e) =>
                          setTypePrefixes((m) => ({ ...m, [x.key]: e.target.value }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div>
              <label className="label" htmlFor="proj-desc">
                {t('proj.desc')}
              </label>
              <textarea
                id="proj-desc"
                className="input min-h-[64px] resize-y"
                disabled={saving}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('proj.descPh')}
              />
            </div>
          </div>
        </details>
      </form>
    </Modal>
  )
}

export default function ProjectSelect() {
  const { projects, loading, error, openProject, removeProject, refreshProjects } = useProject()
  // Projeler arası görev kutusu rozeti (GET /api/me/work/counts): proje başına bekleyen iş sayısı.
  const work = useCrossProjectWork()
  const { currentUser, logout, canCreateProject, refreshCapabilities } = useAuth()
  const { t, lang, toggleLang } = useLang()
  const visitScope =
    !loading && projects.length && currentUser?.id && !isSystemAdmin(currentUser)
      ? JSON.stringify([
          currentUser.id,
          currentUser.roleKey,
          currentUser.permissions,
          projects.map(({ id, myRoleKey }) => [id, myRoleKey]).sort(),
        ])
      : null
  const visitBadges = useProjectVisitBadges(visitScope)
  const [createOpen, setCreateOpen] = useState(false)
  const [membersProject, setMembersProject] = useState(null)
  const [deletedLogOpen, setDeletedLogOpen] = useState(false)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null)
  // "Yeni Proje" bir SISTEM yetenegidir (capabilities.createProject); proje ici
  // islemler (uye yonetimi, silme) satirdaki proje rolune baglidir.
  const canManageProjects = canCreateProject
  const isLeadOf = (p) => (p.isProjectLead ?? p.myRoleKey === 'pm') === true
  // Arşivleme: Proje Yürütücüsü ya da Yönetici (gözetim rolü, sunucu 'yonetici' döner).
  const canArchiveOf = (p) => isLeadOf(p) || p.myRoleKey === 'yonetici'
  const currentMembersProject = projects.find((p) => p.id === membersProject?.id && isLeadOf(p))
  const currentDeleteTarget = projects.find((p) => p.id === deleteTarget?.id && isLeadOf(p))
  useEffect(() => {
    if (membersProject && !currentMembersProject) setMembersProject(null)
    if (deleteTarget && !currentDeleteTarget) setDeleteTarget(null)
  }, [membersProject, currentMembersProject, deleteTarget, currentDeleteTarget])
  const needsCaps = currentUser && currentUser.capabilities === undefined
  useEffect(() => {
    // Eski oturumlarda yetenekler yoktur: bir kez GET /auth/me ile tazele.
    if (needsCaps) refreshCapabilities?.()
  }, [needsCaps, refreshCapabilities])

  const handleDelete = (p) => {
    setDeleteTarget(p)
  }
  const confirmDelete = async (reason) => {
    if (!currentDeleteTarget) return
    await removeProject(currentDeleteTarget.id, reason)
    setDeleteTarget(null)
  }

  const handleMembers = (p) => {
    setMembersProject(p)
  }

  // Madde 42/43: arşiv (varsayılan listede gizli; "Arşiv" görünümü) ve içerikli kopya.
  const [view, setView] = useState('active')
  const [archiveTarget, setArchiveTarget] = useState(null)
  const [cloneSource, setCloneSource] = useState(null)
  const [actionError, setActionError] = useState('')
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const archivedCount = projects.filter((p) => p.archivedAt).length
  const showArchived = view === 'archived' && archivedCount > 0
  const visibleProjects = projects.filter((p) => Boolean(p.archivedAt) === showArchived)
  const handleArchive = async (p) => {
    setActionError('')
    if (!p.archivedAt) return setArchiveTarget(p)
    const ok = await askConfirm({
      title: t('adp.archive.unTitle'),
      message: t('adp.archive.unConfirm', { name: p.name }),
      confirmLabel: t('adp.archive.unarchive'),
      tone: 'primary',
    })
    if (!ok) return
    try {
      await unarchiveProject(p.id)
      await refreshProjects()
    } catch (err) {
      setActionError(plusErrorText(err, t, err?.message))
    }
  }
  const handleClone = (p) => {
    setCloneSource(p)
  }
  // Kartın TEK "Diğer işlemler" menüsü: yalnız kullanıcının yapabildiği işler; Sil en sonda.
  const cardActions = (p) =>
    [
      {
        key: 'open',
        label: lang === 'en' ? 'Open Project' : 'Projeyi Aç',
        onSelect: () => openProject(p.id),
      },
      isLeadOf(p) && {
        key: 'members',
        label: lang === 'en' ? 'Manage Members' : 'Üyeleri Yönet',
        icon: <IconUsers size={14} />,
        onSelect: () => handleMembers(p),
        testId: `project-members-${p.id}`,
      },
      canManageProjects && {
        key: 'clone',
        label: lang === 'en' ? 'Copy Project' : 'Projeyi Kopyala',
        icon: <IconCopy size={14} />,
        onSelect: () => handleClone(p),
        testId: `project-clone-${p.id}`,
      },
      canArchiveOf(p) && {
        key: 'archive',
        label: p.archivedAt
          ? lang === 'en'
            ? 'Restore From Archive'
            : 'Arşivden Çıkar'
          : t('adp.archive.archive'),
        icon: p.archivedAt ? <IconUnlock size={14} /> : <IconLock size={14} />,
        onSelect: () => handleArchive(p),
        testId: `project-archive-${p.id}`,
      },
      isLeadOf(p) && {
        key: 'delete',
        label: lang === 'en' ? 'Delete Project' : 'Projeyi Sil',
        icon: <IconTrash size={14} />,
        onSelect: () => handleDelete(p),
        danger: true,
        separatorBefore: true,
        testId: `project-delete-${p.id}`,
      },
    ].filter(Boolean)

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950">
      {/* Ust bar */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white/80 px-6 py-3.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
        <div className="flex items-center gap-3">
          <Logo size={36} />
          <div className="leading-tight">
            <BrandName nameClassName="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white" />
            <div className="text-xs text-slate-400">{t('proj.pickToStart')}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={toggleLang} className="btn-secondary !px-2.5 text-xs font-bold">
            {lang === 'tr' ? 'TR' : 'EN'}
          </button>
          <span className="hidden text-sm text-slate-500 sm:inline dark:text-slate-400">
            {currentUser?.name}
          </span>
          <button onClick={logout} className="btn-ghost text-sm">
            {t('topbar.logout')}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {t('proj.savedTitle')}
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('proj.savedSub')}</p>
          </div>
          <div className="flex items-center gap-2">
            {canViewProjectDeletions(currentUser) && (
              <button onClick={() => setDeletedLogOpen(true)} className="btn-secondary">
                <IconHistory size={16} /> {t('proj.deletedLog')}
              </button>
            )}
            {canManageProjects && (
              <button onClick={() => setCreateOpen(true)} className="btn-primary">
                <IconPlus size={18} /> {t('proj.new')}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <span>
              {t('proj.loadError')}: {error}
            </span>
            <Button type="button" size="sm" onClick={() => refreshProjects()} disabled={loading}>
              {t('mx.retry')}
            </Button>
          </div>
        )}

        {actionError && (
          <div role="alert" className="ap-note ap-note--error mb-6">
            {actionError}
          </div>
        )}
        {!loading && archivedCount > 0 && (
          <div className="ap-seg mb-4" role="group" aria-label={t('adp.archive.viewLabel')}>
            <button type="button" aria-pressed={!showArchived} onClick={() => setView('active')}>
              {t('adp.archive.viewActive')}
            </button>
            <button
              type="button"
              aria-pressed={showArchived}
              onClick={() => setView('archived')}
              data-testid="projects-archive-filter"
            >
              {t('adp.archive.viewArchived', { n: archivedCount })}
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
          </div>
        ) : error ? null : projects.length > 0 && visibleProjects.length === 0 ? (
          <div
            className="card py-10 text-center text-sm text-slate-500 dark:text-slate-400"
            data-testid="projects-all-archived"
          >
            {t('adp.archive.allArchived')}
          </div>
        ) : projects.length === 0 ? (
          <div className="card flex flex-col items-center justify-center gap-3 py-16 text-center">
            <p className="text-base font-semibold text-slate-600 dark:text-slate-300">
              {t('proj.empty')}
            </p>
            <p className="max-w-md text-sm text-slate-400">
              {canManageProjects ? t('proj.emptySub') : t('proj.emptyNoCreate')}
            </p>
            {canManageProjects && (
              <button onClick={() => setCreateOpen(true)} className="btn-primary mt-2">
                <IconPlus size={18} /> {t('proj.new')}
              </button>
            )}
          </div>
        ) : (
          <div className="sx-stagger-grid grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleProjects.map((p) => {
              const c = p._count || {}
              const visit = visitBadges.get(p.id)
              const actions = cardActions(p)
              return (
                <div
                  key={p.id}
                  onClick={() => openProject(p.id)}
                  {...actionTarget}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    actionTarget.onKeyDown(e)
                    if (e.defaultPrevented) return
                    if (e.key === 'Enter' || e.key === ' ') openProject(p.id)
                  }}
                  className="card group flex cursor-pointer flex-col gap-3 p-5 text-left transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 flex-1 [overflow-wrap:anywhere] text-lg font-bold text-slate-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-400">
                      {p.name}
                    </h3>
                    {actions.length > 0 && (
                      // Menü gövdeye taşınır ama React olayları karta kabarcıklanır: kart açılmasın.
                      <span
                        className="-mr-1.5 -mt-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <ContextActions
                          label={t('proj.card.moreFor', { name: p.name })}
                          trigger={<IconMore size={16} />}
                          items={actions}
                          testId={`project-more-${p.id}`}
                        />
                      </span>
                    )}
                  </div>
                  {p.archivedAt && (
                    <span
                      className="ap-archived-tag w-fit"
                      data-testid={`project-archived-${p.id}`}
                    >
                      {t('adp.archive.tag')}
                    </span>
                  )}
                  <p className="min-h-[40px] flex-1 text-sm text-slate-500 dark:text-slate-400">
                    {p.description || t('proj.noDesc')}
                  </p>
                  {(p.myRoleKey || p.myRoleName) && (
                    <p
                      data-testid={`project-role-${p.id}`}
                      className="text-xs font-semibold text-slate-500 dark:text-slate-400"
                    >
                      {t('proj.myRole')}:{' '}
                      <span className="text-slate-700 dark:text-slate-200">
                        {roleDisplayName(p.myRoleKey, p.myRoleName, t)}
                      </span>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 text-xs font-semibold">
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                      {c.requirements ?? 0} {t('proj.stat.reqs')}
                    </span>
                    <span className="rounded-full bg-fuchsia-50 px-2 py-0.5 text-fuchsia-700 dark:bg-fuchsia-950/40 dark:text-fuchsia-300">
                      {c.testCases ?? 0} {t('proj.stat.tests')}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {c.links ?? 0} {t('proj.stat.links')}
                    </span>
                  </div>
                  {typeof p.verifiedPercent === 'number' && (
                    <div
                      data-testid={`project-verified-${p.id}`}
                      className="flex flex-col gap-1"
                      title={t('at.verified.definition')}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <span>{t('proj.verified')}</span>
                        <span>%{p.verifiedPercent}</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={t('proj.verified')}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={p.verifiedPercent}
                        className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                      >
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${p.verifiedPercent}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {work[p.id] > 0 && (
                    <p
                      data-testid={`project-work-${p.id}`}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-300"
                    >
                      ● {t('review.inbox.projectWork', { n: work[p.id] })}
                    </p>
                  )}
                  {visit && (
                    <p
                      data-testid={`project-visit-${p.id}`}
                      className="w-fit max-w-full rounded-md bg-ui-accent-soft px-2 py-1 text-xs font-semibold text-ui-accent-soft-fg"
                    >
                      {t(
                        visit.sinceSource === 'default'
                          ? 'visit.projectBadgeDefault'
                          : 'visit.projectBadge',
                        { count: visit.total.toLocaleString(lang) },
                      )}
                    </p>
                  )}
                  <div className="flex items-center gap-1 text-xs font-bold text-brand-600 opacity-0 transition-opacity group-hover:opacity-100 dark:text-brand-400">
                    {t('proj.open')} <IconChevron size={14} />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </main>

      <CreateModal open={createOpen} onClose={() => setCreateOpen(false)} />
      {currentMembersProject && (
        <MembersModal
          open
          project={currentMembersProject}
          onClose={() => setMembersProject(null)}
        />
      )}
      {currentDeleteTarget && (
        <ProjectDeleteDialog
          open
          project={currentDeleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDelete={confirmDelete}
          onArchive={
            currentDeleteTarget.archivedAt || !canArchiveOf(currentDeleteTarget)
              ? undefined
              : () => {
                  setArchiveTarget(currentDeleteTarget)
                  setDeleteTarget(null)
                }
          }
        />
      )}
      <DeletedProjectsModal open={deletedLogOpen} onClose={() => setDeletedLogOpen(false)} />
      <ReasonModal
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        title={t('adp.archive.title')}
        itemLabel={archiveTarget?.name}
        hint={t('adp.archive.hint')}
        confirmLabel={t('adp.archive.archive')}
        tone="primary"
        onConfirm={async (reason) => {
          try {
            await archiveProject(archiveTarget.id, reason)
          } catch (err) {
            throw Object.assign(new Error(plusErrorText(err, t, err?.message)), { code: null })
          }
          setArchiveTarget(null)
          await refreshProjects()
        }}
      />
      {cloneSource && (
        <CloneProjectModal
          project={cloneSource}
          onClose={() => setCloneSource(null)}
          onCloned={() => refreshProjects()}
          onOpen={(np) => {
            setCloneSource(null)
            setView('active')
            openProject(np.id)
          }}
        />
      )}
      {confirmDialog}
    </div>
  )
}
