import { Segments } from '../components/common/ButtonMotions.jsx'
// ============================================================================
//  ProjectSelect.jsx  —  Proje Secim / Yonetim ekrani.
//  Girisin ardindan dogrudan Dashboard yerine bu ekran gelir.
//    - Kayitli Projeler  : DB'den gelen projeler (tiklaninca o projenin
//      kapsaminda calisma alanina girilir).
//    - Erişim gereken projeler yalnızca talep penceresini açar.
//    - Proje Olustur     : ad yeter (Enter ile kaydet); kod oneki addan onerilir ve
//      tur kisaltmalariyla birlikte kapali "Kayit numaralari" bolumundedir. Belge haritasi: hazir belge seti /
//      belge adi secimi YOKTUR; proje belgesiz baslar, belgeler ad + kisa kodla kurulur.
//  Her proje kendi ID kapsaminda izole veri tutar.
// ============================================================================
import AdminTools from '../admin/AdminTools.jsx'
import { AdminNote } from '../admin/AdminParts.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import { ADMIN_ICONS, BAR_ICONS } from '../components/common/actionIcons.js'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { useCrossProjectWork } from '../hooks/useCrossProjectWork.js'
import { useEffect, useId, useRef, useState } from 'react'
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
  IconUsers,
  IconSettings,
  IconCopy,
  IconLock,
  IconUnlock,
  IconMore,
} from '../components/common/Icons.jsx'
import { Badge, Button, EmptyState, Input, SearchInput } from '../components/ui/index.js'
import CreationField from '../components/creation/CreationField.jsx'
import MembersModal from '../components/projects/MembersModal.jsx'
import ProjectAccessCards from '../components/projects/ProjectAccessCards.jsx'
import { useProjectAccessCatalog } from '../components/projects/useProjectAccessCatalog.js'
import { foldLoose } from '../utils/search.js'
import CloneProjectModal from '../admin/CloneProjectModal.jsx'
import { archiveProject, unarchiveProject, plusErrorText } from '../admin/adminPlusService.js'
import { useConfirm } from '../hooks/useDialogs.jsx'
import '../styles/admin-shell.css'
import '../styles/motion-shell.css'
import { windowTitle } from '../utils/uiHeading.js'
import { formatPercent } from '../utils/percent.js'
import Meter from '../components/ui/Meter.jsx'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import { useSettledSignal } from '../components/ui/useOutcomeSignal.js'
import { useThemeTraits } from '../utils/themeTraits.js'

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
  const [invalidField, setInvalidField] = useState(null)
  const [saving, setSaving] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [engineering, setEngineering] = useState(true)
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
    setInvalidField(null)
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
    const form = e.currentTarget
    let prefix = codePrefix.trim()
    // Ad yazılıp hemen "Oluştur"a basılırsa önerilen önek daha gelmemiştir. Beklenir.
    if (name.trim() && !prefix && !prefixTouched.current) {
      setSaving(true)
      const res = await suggestProjectPrefix(name.trim()).catch(() => null)
      setSaving(false)
      prefix = res?.suggestion || ''
      setCodePrefix(prefix)
    }
    const missing = !name.trim() ? 'proj-name' : !prefix ? 'proj-code-prefix' : null
    setInvalidField(missing)
    if (missing) {
      setError('')
      const field = form.elements.namedItem(missing)
      if (missing === 'proj-name') return field.focus()
      // Kod öneki kapalı bölümdedir. Bölüm açılmadan odak alamaz.
      setDetailsOpen(true)
      requestAnimationFrame(() => field.focus())
      return
    }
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
      const base = [name.trim(), description.trim(), prefix]
      // Belge profili ve şablon gönderilmez; belgeler proje içinde oluşturulur.
      const prefixArg = Object.keys(overrides).length ? overrides : undefined
      const extra = engineering
        ? prefixArg && [undefined, undefined, prefixArg]
        : [undefined, undefined, prefixArg, undefined, { engineering: false }]
      const created = await createProject(...base, ...(extra || []))
      setTypePrefixes({})
      setName('')
      setDescription('')
      setCodePrefix('')
      setEngineering(true)
      prefixTouched.current = false
      setDetailsOpen(false)
      onClose()
      // Yeni proje doğrudan boş belge haritasında açılır; "Aç" tıklaması gerekmez.
      if (created?.id) openProject(created.id)
    } catch (err) {
      // Reddedilen değer kapalı bölümde olabilir.
      if (err?.status === 400) setDetailsOpen(true)
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={saving ? undefined : onClose}
      title={windowTitle(t('creation.project'))}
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
      <form id="proj-form" noValidate onSubmit={submit} className="space-y-3">
        {error && (
          <AdminNote tone="err" inline role="alert">
            {error}
          </AdminNote>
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
              if (invalidField === 'proj-name' && e.target.value.trim()) setInvalidField(null)
              if (!prefixTouched.current) setCodePrefix('')
            }}
            placeholder={t('proj.namePh')}
            maxLength={200}
            aria-invalid={invalidField === 'proj-name'}
            aria-describedby={invalidField === 'proj-name' ? 'proj-name-error' : undefined}
            required
            disabled={saving}
          />
          {invalidField === 'proj-name' && (
            <p id="proj-name-error" role="alert" className="mt-1 text-xs text-ui-err">
              {t('proj.nameRequired')}
            </p>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="proj-desc">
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
        <div>
          <label className="flex items-center gap-2 text-sm text-ui-text">
            <input
              type="checkbox"
              className="ui-focus h-4 w-4 accent-brand-600"
              data-testid="proj-engineering"
              checked={engineering}
              disabled={saving}
              aria-describedby="proj-engineering-help"
              onChange={(e) => setEngineering(e.target.checked)}
            />
            {t('proj.engineering')}
          </label>
          <p
            id="proj-engineering-help"
            className="mt-1 pl-6 text-xs leading-relaxed text-ui-text-2"
          >
            {t('proj.engineering.help')}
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
            <div>
              <CreationField label={t('creation.prefix')} help={t('creation.prefixHelp')}>
                <Input
                  id="proj-code-prefix"
                  className="font-mono"
                  value={codePrefix}
                  onChange={(e) => {
                    prefixTouched.current = true
                    setCodePrefix(e.target.value)
                    if (invalidField === 'proj-code-prefix' && e.target.value.trim())
                      setInvalidField(null)
                  }}
                  placeholder={t('proj.prefixPh')}
                  maxLength={40}
                  required
                  disabled={saving}
                  aria-invalid={invalidField === 'proj-code-prefix'}
                  aria-describedby={
                    invalidField === 'proj-code-prefix'
                      ? 'proj-code-prefix-error proj-code-prefix-hint'
                      : 'proj-code-prefix-hint'
                  }
                />
              </CreationField>
              {invalidField === 'proj-code-prefix' && (
                <p id="proj-code-prefix-error" role="alert" className="mt-1 text-xs text-ui-err">
                  {t('proj.prefixRequired')}
                </p>
              )}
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
          </div>
        </details>
        {!detailsOpen && codePrefix.trim() && (
          <p className="text-xs text-ui-text-2 [overflow-wrap:anywhere]" data-testid="proj-number">
            {t('proj.numberExample', { code: `${codePrefix.trim()}-${examplePrefix}-001` })}
          </p>
        )}
      </form>
    </Modal>
  )
}

export default function ProjectSelect() {
  const auth = useAuth()
  // Do not carry the search, request draft or decision notes across accounts.
  return <ProjectPicker key={auth.currentUser?.id} auth={auth} />
}

// Karttaki sayılar okuyanın açabildiği kayıtlardır (backend projectCounts.js). Mühendislik ekranları
// kapalı projede test ayrıca yazılmaz; haritadaki gibi "madde" gereksinim ve testlerin toplamıdır.
// Sunucu sayı vermediyse (okuma yetkisi yok, hata) sıfır yazılmaz, o sayı hiç gösterilmez.
function projectStats(count, engineering, t) {
  const { requirements, testCases, links } = count || {}
  const known = (...values) => values.every((n) => typeof n === 'number')
  return [
    engineering && known(requirements) && `${requirements} ${t('proj.stat.reqs')}`,
    engineering && known(testCases) && `${testCases} ${t('proj.stat.tests')}`,
    !engineering &&
      known(requirements, testCases) &&
      t('proj.stat.items', { n: requirements + testCases }),
    known(links) && `${links} ${t('proj.stat.links')}`,
  ].filter(Boolean)
}

function ProjectPicker({ auth }) {
  const {
    projects,
    loading,
    error,
    accessRemoved,
    dismissAccessRemoved,
    openProject,
    removeProject,
    refreshProjects,
  } = useProject()
  // Projeler arası görev kutusu rozeti (GET /api/me/work/counts): proje başına bekleyen iş sayısı.
  const work = useCrossProjectWork()
  const { currentUser, logout, canCreateProject, refreshCapabilities } = auth
  const { t, lang } = useLang()
  const catalog = useProjectAccessCatalog(currentUser?.id, refreshProjects)
  const [search, setSearch] = useState('')
  const projectSearchId = useId()
  const searchLabel = lang === 'en' ? 'Search by project name' : 'Proje adına göre ara'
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
  // The lists can temporarily overlap during approval. Only context rows can open a workspace.
  const memberIds = new Set(projects.map((project) => project.id))
  const locked = catalog.projects.filter((project) => !memberIds.has(project.id))
  const archivedCount =
    projects.filter((p) => p.archivedAt).length + locked.filter((p) => p.archived).length
  const showArchived = view === 'archived' && archivedCount > 0
  const needle = foldLoose(search.trim())
  const matches = (p) => !needle || foldLoose(p.name).includes(needle)
  const visibleProjects = projects.filter(
    (p) => Boolean(p.archivedAt) === showArchived && matches(p),
  )
  const visibleLocked = locked.filter((p) => p.archived === showArchived && matches(p))
  const refreshing = loading || catalog.loading
  const [refreshed, armRefresh] = useSettledSignal(refreshing ? null : !catalog.failed)
  const { glyphs } = useThemeTraits()
  // Projeler gelince sayfa zıplamasın diye kilitli olanlar ilk listeyle birlikte belirir. Sonraki
  // yenilemede kalırlar: yoksa açık talep penceresi kapanır, yazılan gerekçe silinirdi.
  const listed = useRef(false)
  if (!loading) listed.current = true
  const emptyView =
    !refreshing && !catalog.failed && !visibleProjects.length && !visibleLocked.length
  const noMembership =
    !loading &&
    !error &&
    !canManageProjects &&
    !projects.length &&
    !needle &&
    (visibleLocked.length > 0 || catalog.loading || catalog.failed)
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
        label: lang === 'en' ? 'Open project' : 'Projeyi aç',
        onSelect: () => openProject(p.id),
      },
      isLeadOf(p) && {
        key: 'members',
        label: lang === 'en' ? 'Manage members' : 'Üyeleri yönet',
        icon: <IconUsers size={14} />,
        onSelect: () => handleMembers(p),
        testId: `project-members-${p.id}`,
      },
      canManageProjects && {
        key: 'clone',
        label: lang === 'en' ? 'Copy project' : 'Projeyi kopyala',
        icon: <IconCopy size={14} />,
        onSelect: () => handleClone(p),
        testId: `project-clone-${p.id}`,
      },
      canArchiveOf(p) && {
        key: 'archive',
        label: p.archivedAt
          ? lang === 'en'
            ? 'Restore from archive'
            : 'Arşivden çıkar'
          : t('adp.archive.archive'),
        icon: p.archivedAt ? <IconUnlock size={14} /> : <IconLock size={14} />,
        onSelect: () => handleArchive(p),
        testId: `project-archive-${p.id}`,
      },
      isLeadOf(p) && {
        key: 'delete',
        label: lang === 'en' ? 'Delete project' : 'Projeyi sil',
        icon: <IconTrash size={14} />,
        onSelect: () => handleDelete(p),
        danger: true,
        separatorBefore: true,
        testId: `project-delete-${p.id}`,
      },
    ].filter(Boolean)

  return (
    <div className="gx-projects flex h-screen flex-col overflow-hidden bg-ui-bg">
      <header className="flex shrink-0 items-start gap-3 border-b border-ui-line bg-ui-surface p-3">
        <span className="gx-topbar contents">
          <span className="gx-bar-brand flex shrink-0 items-center gap-2 max-sm:hidden">
            <Logo size={28} className="shrink-0" />
            <BrandName nameClassName="text-[13px] font-extrabold tracking-tight text-ui-text" />
          </span>
        </span>
        <section className="gx-page-bar flex min-w-0 flex-1 items-center gap-3">
          <HeadingHelp
            title={t('proj.savedTitle')}
            help={
              lang === 'en'
                ? 'Open a project or select a locked project to request access.'
                : 'Bir proje açın veya erişim talep etmek için kilitli bir proje seçin.'
            }
          >
            <h1 className="text-base font-bold text-ui-text">{t('proj.savedTitle')}</h1>
          </HeadingHelp>
          {!loading && visibleProjects.length > 0 && (
            <span className="gx-page-count whitespace-nowrap text-[13px] tabular-nums text-ui-text-2 max-sm:hidden">
              {t(visibleProjects.length === 1 ? 'adp.count.projects.one' : 'adp.count.projects', {
                n: visibleProjects.length,
              })}
            </span>
          )}
          <AdminTools user={currentUser || {}} onLogout={logout}>
            {canViewProjectDeletions(currentUser) && (
              <Button onClick={() => setDeletedLogOpen(true)} data-icon-only="">
                <ADMIN_ICONS.deletions size={17} /> {t('proj.deletedLog')}
              </Button>
            )}
            {canManageProjects && (
              <Button variant="primary" onClick={() => setCreateOpen(true)} data-icon-only="">
                <BAR_ICONS.add size={17} /> {t('proj.new')}
              </Button>
            )}
          </AdminTools>
        </section>
      </header>

      <main
        id="main-content"
        data-fill="false"
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain p-3"
      >
        <div className="gx-project-tools flex shrink-0 items-center gap-2">
          <SearchInput
            id={projectSearchId}
            className={`min-w-0 flex-1 ${emptyView && needle ? '[&::-webkit-search-cancel-button]:hidden' : ''}`}
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {archivedCount > 0 && (
            <Segments
              value={showArchived}
              className="gx-seg flex shrink-0"
              role="group"
              aria-label={t('adp.archive.viewLabel')}
            >
              <button
                type="button"
                className="ui-focus"
                aria-pressed={!showArchived}
                onClick={() => setView('active')}
              >
                {t('adp.archive.viewActive')}
              </button>
              <button
                type="button"
                className="ui-focus"
                aria-pressed={showArchived}
                onClick={() => setView('archived')}
                data-testid="projects-archive-filter"
              >
                {t('adp.archive.viewArchived', { n: archivedCount })}
              </button>
            </Segments>
          )}
          <Button
            onClick={() => {
              armRefresh()
              catalog.refresh()
            }}
            loading={refreshing}
            data-icon-only=""
          >
            {glyphs && <OutcomeIcon an="yenile" signal={refreshed} />}
            {lang === 'en' ? 'Refresh projects' : 'Projeleri yenile'}
          </Button>
        </div>

        {error && (
          <AdminNote
            tone="err"
            role="alert"
            action={
              <Button size="sm" onClick={catalog.refresh} disabled={loading}>
                {t('mx.retry')}
              </Button>
            }
          >
            {t('proj.loadError')}: {error}
          </AdminNote>
        )}

        {accessRemoved && (
          <AdminNote
            tone="info"
            role="alert"
            data-testid="project-access-removed"
            action={
              <Button size="sm" onClick={dismissAccessRemoved}>
                {t('common.close')}
              </Button>
            }
          >
            {t('ps.accessRemoved', { name: accessRemoved.name })}
          </AdminNote>
        )}

        {actionError && (
          <AdminNote tone="err" role="alert">
            {actionError}
          </AdminNote>
        )}

        {loading ? (
          <p className="gx-wait px-4 text-[13px] text-ui-text-3">{t('app.loading')}</p>
        ) : error ? null : emptyView ? (
          <div className="card flex flex-1 items-center justify-center">
            {needle ? (
              <div role="status">
                <EmptyState
                  illustration="search"
                  title={
                    lang === 'en'
                      ? 'No matching projects in this view.'
                      : 'Bu görünümde aramanızla eşleşen proje yok.'
                  }
                  action={
                    <Button
                      onClick={() => {
                        setSearch('')
                        document.getElementById(projectSearchId)?.focus()
                      }}
                    >
                      {lang === 'en' ? 'Clear search' : 'Aramayı temizle'}
                    </Button>
                  }
                />
              </div>
            ) : archivedCount > 0 ? (
              <div data-testid="projects-all-archived">
                <EmptyState
                  icon={<ADMIN_ICONS.projects size={32} />}
                  title={lang === 'en' ? 'There are no active projects.' : 'Etkin proje yok.'}
                  hint={
                    lang === 'en'
                      ? 'Select Archive to see archived projects.'
                      : 'Arşivdeki projeleri görmek için Arşiv’i seçin.'
                  }
                />
              </div>
            ) : (
              <EmptyState
                icon={<ADMIN_ICONS.projects size={32} />}
                title={t('proj.empty')}
                hint={canManageProjects ? t('proj.emptySub') : t('proj.emptyNoCreate')}
                action={
                  canManageProjects && (
                    <Button variant="soft" onClick={() => setCreateOpen(true)}>
                      <IconPlus size={16} /> {t('proj.new')}
                    </Button>
                  )
                }
              />
            )}
          </div>
        ) : (
          visibleProjects.length > 0 && (
            <div className="sx-stagger-grid gx-project-grid">
              {visibleProjects.map((p) => {
                // Mühendislik ekranları kapalı projede test sayısı ve doğrulama oranı anlamsızdır.
                const engineering = p.expertModules?.engineering !== false
                const visit = visitBadges.get(p.id)
                const actions = cardActions(p)
                const stats = projectStats(p._count, engineering, t)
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
                    className="card gx-project-card ui-focus"
                  >
                    <div className="flex min-h-8 items-start gap-2">
                      <h3 className="min-w-0 flex-1 py-1.5 text-[15px] font-semibold leading-5 text-ui-text [overflow-wrap:anywhere]">
                        {p.name}
                      </h3>
                      {p.archivedAt && (
                        <span className="flex h-8 items-center">
                          <Badge data-testid={`project-archived-${p.id}`}>
                            {t('adp.archive.tag')}
                          </Badge>
                        </span>
                      )}
                      {actions.length > 0 && (
                        // Menü gövdeye taşınır ama React olayları karta kabarcıklanır: kart açılmasın.
                        <span
                          className="gx-project-more -mr-2 shrink-0"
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
                    <p className="text-[13px] leading-5 text-ui-text-2 [overflow-wrap:anywhere]">
                      {p.description || t('proj.noDesc')}
                    </p>
                    <div className="mt-auto space-y-1 text-xs leading-4 text-ui-text-2">
                      {(p.myRoleKey || p.myRoleName) && (
                        <p data-testid={`project-role-${p.id}`}>
                          {t('proj.myRole')}: {roleDisplayName(p.myRoleKey, p.myRoleName, t)}
                        </p>
                      )}
                      <p className="tabular-nums">
                        {typeof p.documentCount === 'number' && (
                          <span
                            data-testid={`project-documents-${p.id}`}
                            className="whitespace-nowrap"
                          >
                            {t('proj.documents', { n: p.documentCount })}
                          </span>
                        )}
                        {stats.map((text, i) => (
                          <span key={text}>
                            {(i > 0 || typeof p.documentCount === 'number') && ' · '}
                            <span className="whitespace-nowrap">{text}</span>
                          </span>
                        ))}
                      </p>
                    </div>
                    {engineering && typeof p.verifiedPercent === 'number' && (
                      <div
                        data-testid={`project-verified-${p.id}`}
                        className="space-y-2 text-xs leading-4 text-ui-text-2"
                        title={t('at.verified.definition')}
                      >
                        <div className="flex items-center justify-between tabular-nums">
                          <span>{t('proj.verified')}</span>
                          <span>{formatPercent(p.verifiedPercent)}</span>
                        </div>
                        <Meter
                          role="progressbar"
                          label={t('proj.verified')}
                          value={p.verifiedPercent}
                          className="h-1 bg-ui-line"
                        />
                      </div>
                    )}
                    {(work[p.id] > 0 || visit) && (
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs leading-4 text-ui-text-2">
                        {work[p.id] > 0 && (
                          <button
                            type="button"
                            data-testid={`project-work-${p.id}`}
                            aria-label={t('ps.openWork', { name: p.name, n: work[p.id] })}
                            onClick={(e) => {
                              e.stopPropagation()
                              openProject(p.id, 'review')
                            }}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="ui-focus gx-hit rounded text-left font-semibold text-ui-accent hover:underline"
                          >
                            {t('review.inbox.projectWork', { n: work[p.id] })}
                          </button>
                        )}
                        {visit && (
                          <p data-testid={`project-visit-${p.id}`}>
                            {t(
                              visit.sinceSource === 'default'
                                ? 'visit.projectBadgeDefault'
                                : 'visit.projectBadge',
                              { count: visit.total.toLocaleString(lang) },
                            )}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        )}
        {noMembership && (
          <AdminNote tone="info">
            {lang === 'en'
              ? 'You have not been assigned to a project yet.'
              : 'Henüz bir projeye atanmadınız.'}
          </AdminNote>
        )}
        {catalog.loading && !loading && (
          <p role="status" className="gx-wait px-4 text-[13px] text-ui-text-3">
            {lang === 'en' ? 'Loading other projects…' : 'Diğer projeler yükleniyor…'}
          </p>
        )}
        {catalog.failed && (
          <AdminNote tone="err" role="alert">
            {lang === 'en'
              ? 'Could not load other projects. Refresh the project list to try again.'
              : 'Diğer projeler yüklenemedi. Yeniden denemek için proje listesini yenileyin.'}
          </AdminNote>
        )}
        <ProjectAccessCards
          projects={listed.current ? visibleLocked : []}
          refreshing={refreshing}
          requestAccess={catalog.requestAccess}
        />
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
