// ============================================================================
//  ProjectLeadsPage.jsx — Admin konsolu: proje yürütücüleri / yürütücüsüz projeler.
//  GET /api/admin/projects -> her proje için ad, üye sayısı, yürütücüler ve `orphaned`.
//  Atama: POST /api/admin/projects/:projectId/lead { userId } (kişi `pm` rolünü taşımalıdır).
//  Admin proje İÇERİĞİNİ açamaz: bu ekran yalnız üyelik meta verisini gösterir ve
//  yazar; yürütücüsüz kalan projeyi kurtarmak için vardır.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { IconCheck } from '../components/common/Icons.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import Modal from '../components/common/Modal.jsx'
import { assignProjectLead, listAdminProjects, listUsers } from '../services/adminService.js'
import { formatDateTime } from '../utils/format.js'
import { emitNotice } from '../utils/notify.js'
import { roleErrorText } from '../utils/roles.js'
import { Badge, Button, EmptyState, SearchInput, Select } from '../components/ui/index.js'
import { AdminCount, AdminList, AdminNote, RowButton } from './AdminParts.jsx'
import { IconArchive, IconArchiveOut, IconUserPlus } from './adminGlyphs.jsx'
import { eligibleLeads } from './leadEligibility.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { adminArchiveProject, adminUnarchiveProject, plusErrorText } from './adminPlusService.js'
import SearchSelect from '../components/common/SearchSelect.jsx'

const notice = (key, name) => emitNotice(key, 'success', { name }, { check: true })

/** Hiç proje yokken sıradaki iş ve kimin yapacağı. */
function FirstProjectSteps({ hasLead, onCreateLead }) {
  const { t } = useLang()
  return (
    <div className="card p-4" data-testid="empty-state">
      <h2 className="text-sm font-bold text-ui-text">{t('admin.leads.empty')}</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-[13px] text-ui-text-2">
        <li data-done={hasLead ? 'true' : 'false'} className={hasLead ? 'text-ui-text-3' : ''}>
          {t('admin.leads.step1')}
          {hasLead && (
            <span className="ml-2 inline-block align-text-bottom text-ui-ok">
              <IconCheck size={16} />
              <span className="sr-only">{t('admin.setup.doneSr')}</span>
            </span>
          )}
        </li>
        <li>{t('admin.leads.step2')}</li>
        <li>{t('admin.leads.step3')}</li>
      </ol>
      {!hasLead && onCreateLead && (
        <Button variant="primary" className="mt-4" onClick={onCreateLead}>
          {t('admin.leads.createLead')}
        </Button>
      )}
    </div>
  )
}

function AssignModal({ project, candidates, onClose, onAssigned }) {
  const { t } = useLang()
  const [userId, setUserId] = useState(candidates[0]?.id || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!userId) return
    setBusy(true)
    setError('')
    try {
      await assignProjectLead(project.id, userId)
      onAssigned(candidates.find((u) => u.id === userId))
    } catch (err) {
      setError(roleErrorText(err, t) || t('form.saveError'))
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('admin.leads.assignTitle')}
      subtitle={project.name}
      maxWidth="max-w-md"
      footer={
        <>
          <button
            type="submit"
            form="assign-lead-form"
            className="btn-primary"
            disabled={busy || !userId}
            data-testid="assign-lead-submit"
          >
            {t('admin.leads.assign')}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            {t('admin.cancel')}
          </button>
        </>
      }
    >
      <form id="assign-lead-form" onSubmit={submit} className="space-y-3">
        {error && (
          <AdminNote tone="err" inline role="alert">
            {error}
          </AdminNote>
        )}
        {candidates.length === 0 ? (
          <p className="text-[13px] text-ui-text-2" data-testid="no-candidates">
            {t('admin.leads.noCandidates')}
          </p>
        ) : (
          <div>
            <label className="label" htmlFor="lead-user-select">
              {t('admin.leads.user')}
            </label>
            <SearchSelect
              id="lead-user-select"
              data-testid="lead-user-select"
              className="input"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            >
              {candidates.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} (@{u.username})
                </option>
              ))}
            </SearchSelect>
            <p className="mt-1 text-xs text-ui-text-3">{t('admin.leads.userHint')}</p>
          </div>
        )}
      </form>
    </Modal>
  )
}

/** Arama (proje adı, yürütücü adı/kullanıcı adı) + durum süzgeci (orphaned | archived). */
export function filterProjects(projects, query, view) {
  const q = (query || '').trim().toLocaleLowerCase('tr-TR')
  return projects.filter((p) => {
    if (view === 'orphaned' && !p.orphaned) return false
    if (view === 'archived' && !p.archivedAt) return false
    if (!q) return true
    return [p.name, ...(p.leads || []).flatMap((l) => [l.name, l.username])]
      .filter(Boolean)
      .some((v) => String(v).toLocaleLowerCase('tr-TR').includes(q))
  })
}

export default function ProjectLeadsPage({ onGoUsers }) {
  const { t } = useLang()
  const [projects, setProjects] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [target, setTarget] = useState(null)
  // Madde 42: yönetici arşive alır (gerekçe zorunlu) / arşivden çıkarır.
  const [archiving, setArchiving] = useState(null)
  const { ask: askConfirm, dialog: confirmDialog } = useConfirm()
  const unarchive = async (p) => {
    const ok = await askConfirm({
      title: t('adp.archive.unTitle'),
      message: t('adp.archive.unConfirm', { name: p.name }),
      confirmLabel: t('adp.archive.unarchive'),
      tone: 'primary',
    })
    if (!ok) return
    try {
      await adminUnarchiveProject(p.id)
      notice('admin.saved.unarchived', p.name)
      reload()
    } catch (e) {
      setError(plusErrorText(e, t, e.message))
    }
  }

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [p, u] = await Promise.all([listAdminProjects(), listUsers()])
      setProjects(Array.isArray(p) ? p : [])
      setUsers(Array.isArray(u) ? u : [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    reload()
  }, [reload])

  const candidates = useMemo(() => eligibleLeads(users), [users])
  // Yürütücüsüz projeler önce: kurtarılması gerekenler en üstte.
  const sorted = useMemo(
    () => [...projects].sort((a, b) => Number(b.orphaned) - Number(a.orphaned)),
    [projects],
  )
  const [query, setQuery] = useState('')
  const [view, setView] = useState('')
  const shown = useMemo(() => filterProjects(sorted, query, view), [sorted, query, view])
  const orphanCount = projects.filter((p) => p.orphaned).length

  return (
    <div className="gx-admin-page" data-testid="project-leads-page">
      <AdminCount unit="adp.count.projects" shown={shown.length} total={projects.length} />
      {error && (
        <AdminNote
          tone="err"
          role="alert"
          action={
            <Button size="sm" onClick={reload}>
              {t('app.retry')}
            </Button>
          }
        >
          {error}
        </AdminNote>
      )}

      {!loading && orphanCount > 0 && (
        <AdminNote role="status" data-testid="orphan-banner">
          {t('admin.leads.orphanBanner', { n: orphanCount })} {t('admin.leads.orphanHint')}
        </AdminNote>
      )}

      {!loading && projects.length > 0 && candidates.length === 0 && (
        <AdminNote
          data-testid="leads-no-user"
          action={
            onGoUsers && (
              <Button size="sm" variant="soft" onClick={onGoUsers}>
                {t('admin.leads.createLead')}
              </Button>
            )
          }
        >
          {t('admin.leads.noCandidates')}
        </AdminNote>
      )}

      {loading && !projects.length ? (
        <p className="gx-wait px-4 text-[13px] text-ui-text-3" role="status">
          {t('admin.loading')}
        </p>
      ) : projects.length === 0 ? (
        !error && <FirstProjectSteps hasLead={candidates.length > 0} onCreateLead={onGoUsers} />
      ) : (
        <>
          <div
            className="grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]"
            role="search"
            aria-label={t('eke.leads.filters')}
          >
            <SearchInput
              aria-label={t('eke.leads.search')}
              placeholder={t('eke.leads.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="leads-search"
            />
            <Select
              aria-label={t('eke.leads.view')}
              value={view}
              onChange={(e) => setView(e.target.value)}
              data-testid="leads-view"
            >
              <option value="">{t('eke.leads.viewAll')}</option>
              <option value="orphaned">{t('eke.leads.viewOrphaned')}</option>
              <option value="archived">{t('eke.leads.viewArchived')}</option>
            </Select>
          </div>
          {shown.length === 0 ? (
            <div className="card">
              <EmptyState illustration="search" title={t('eke.leads.noMatch')} />
            </div>
          ) : (
            <AdminList>
              <table className="gx-admin-table" data-testid="project-leads-table">
                <caption className="sr-only">{t('admin.leads.title')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.deletions.project')}</th>
                    <th scope="col">{t('admin.leads.leads')}</th>
                    <th scope="col" className="w-20 text-right">
                      {t('admin.leads.members')}
                    </th>
                    <th scope="col" className="w-40">
                      {t('admin.leads.created')}
                    </th>
                    <th scope="col" className="w-48">
                      {t('admin.status')}
                    </th>
                    <th scope="col" className="gx-actions-2">
                      <span className="sr-only">{t('admin.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr
                      key={p.id}
                      data-testid={`lead-row-${p.id}`}
                      data-orphaned={p.orphaned ? 'true' : 'false'}
                    >
                      <td className="text-ui-text">{p.name}</td>
                      <td className="text-ui-text-2">
                        {p.leads.length === 0
                          ? '—'
                          : p.leads.map((l, i) => (
                              <span key={l.userId}>
                                {i > 0 && ', '}
                                {l.name} <span className="text-ui-text-3">@{l.username}</span>
                              </span>
                            ))}
                      </td>
                      <td className="tabular-nums text-ui-text-2 lg:text-right">
                        <span className="lg:hidden">{t('admin.leads.members')}: </span>
                        {p.memberCount}
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-ui-text-2">
                        {formatDateTime(p.createdAt)}
                      </td>
                      <td className="text-ui-text-2">
                        <span className="inline-flex flex-wrap items-center gap-1 align-top">
                          {p.orphaned ? (
                            <Badge tone="warn" data-testid="orphan-badge">
                              {t('admin.leads.orphan')}
                            </Badge>
                          ) : (
                            !p.archivedAt && <span>{t('admin.leads.hasLead')}</span>
                          )}
                          {p.archivedAt && (
                            <Badge data-testid={`archived-${p.id}`}>{t('adp.archive.tag')}</Badge>
                          )}
                        </span>
                      </td>
                      <td data-side="">
                        <div className="flex items-center justify-end gap-1">
                          <RowButton
                            icon={IconUserPlus}
                            label={p.orphaned ? t('admin.leads.assign') : t('admin.leads.addLead')}
                            name={p.name}
                            onClick={() => setTarget(p)}
                            data-testid={`assign-lead-${p.id}`}
                          />
                          <RowButton
                            icon={p.archivedAt ? IconArchiveOut : IconArchive}
                            label={
                              p.archivedAt ? t('adp.archive.unarchive') : t('adp.archive.archive')
                            }
                            name={p.name}
                            onClick={() => (p.archivedAt ? unarchive(p) : setArchiving(p))}
                            data-testid={`archive-toggle-${p.id}`}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminList>
          )}
        </>
      )}

      <ReasonModal
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        title={t('adp.archive.title')}
        itemLabel={archiving?.name}
        hint={t('adp.archive.hint')}
        confirmLabel={t('adp.archive.archive')}
        tone="primary"
        onConfirm={async (reason) => {
          try {
            await adminArchiveProject(archiving.id, reason)
          } catch (e) {
            throw Object.assign(new Error(plusErrorText(e, t, e.message)), { code: null })
          }
          notice('admin.saved.archived', archiving.name)
          setArchiving(null)
          reload()
        }}
      />
      {confirmDialog}
      {target && (
        <AssignModal
          project={target}
          candidates={candidates}
          onClose={() => setTarget(null)}
          onAssigned={(user) => {
            if (user) notice('admin.saved.lead', user.name)
            setTarget(null)
            reload()
          }}
        />
      )}
    </div>
  )
}
