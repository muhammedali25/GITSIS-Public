// ============================================================================
//  ProjectLeadsPage.jsx — Admin konsolu: proje liderleri / lidersiz projeler.
//  GET /api/admin/projects -> her proje için ad, üye sayısı, liderler ve `orphaned`.
//  Lider atama: POST /api/admin/projects/:projectId/lead { userId }.
//  Yönetici proje İÇERİĞİNİ açamaz (görev ayrımı): bu ekran yalnız üyelik/lider
//  meta verisini gösterir ve yazar; lidersiz kalan projeyi kurtarmak için vardır.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import Modal from '../components/common/Modal.jsx'
import {
  assignProjectLead,
  listAdminProjects,
  listSystemRoles,
  listUsers,
} from '../services/adminService.js'
import { formatDateTime } from '../utils/format.js'
import { Badge, Button, EmptyState } from '../components/ui/index.js'
import { eligibleLeads } from './leadEligibility.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { adminArchiveProject, adminUnarchiveProject, plusErrorText } from './adminPlusService.js'
import '../styles/admin-plus.css'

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
      onAssigned()
    } catch (err) {
      setError(err.message || t('form.saveError'))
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
          <div
            role="alert"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}
        {candidates.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="no-candidates">
            {t('admin.leads.noCandidates')}
          </p>
        ) : (
          <div>
            <label className="label" htmlFor="lead-user-select">
              {t('admin.leads.user')}
            </label>
            <select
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
            </select>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {t('admin.leads.userHint')}
            </p>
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
  const [roles, setRoles] = useState([])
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
      reload()
    } catch (e) {
      setError(plusErrorText(e, t, e.message))
    }
  }

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [p, u, r] = await Promise.all([
        listAdminProjects(),
        listUsers(),
        listSystemRoles().catch(() => []),
      ])
      setProjects(Array.isArray(p) ? p : [])
      setUsers(Array.isArray(u) ? u : [])
      setRoles(Array.isArray(r) ? r : [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    reload()
  }, [reload])

  const candidates = useMemo(() => eligibleLeads(users, roles), [users, roles])
  // Lidersiz projeler önce: kurtarılması gerekenler en üstte.
  const sorted = useMemo(
    () => [...projects].sort((a, b) => Number(b.orphaned) - Number(a.orphaned)),
    [projects],
  )
  const [query, setQuery] = useState('')
  const [view, setView] = useState('')
  const shown = useMemo(() => filterProjects(sorted, query, view), [sorted, query, view])
  const orphanCount = projects.filter((p) => p.orphaned).length

  return (
    <div className="space-y-4" data-testid="project-leads-page">
      <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="leads-explain">
        {t('admin.leads.explain')}
      </p>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span>{error}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={reload}>
            {t('app.retry')}
          </button>
        </div>
      )}

      {!loading && orphanCount > 0 && (
        <div
          role="status"
          data-testid="orphan-banner"
          className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <span aria-hidden="true" className="font-bold">
            !
          </span>
          <span>
            <strong>{t('admin.leads.orphanBanner', { n: orphanCount })}</strong>{' '}
            {t('admin.leads.orphanHint')}
          </span>
        </div>
      )}

      {loading ? (
        <div className="card text-sm text-slate-500" role="status">
          {t('admin.loading')}
        </div>
      ) : projects.length === 0 ? (
        <div className="card">
          <EmptyState title={t('admin.leads.empty')} />
        </div>
      ) : (
        <>
          <div
            className="flex flex-wrap items-center gap-2.5"
            role="search"
            aria-label={t('eke.leads.filters')}
          >
            <input
              type="search"
              className="input min-w-[220px] flex-1 !py-1.5 text-sm"
              aria-label={t('eke.leads.search')}
              placeholder={t('eke.leads.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="leads-search"
            />
            <select
              className="input !py-1.5 text-sm"
              aria-label={t('eke.leads.view')}
              value={view}
              onChange={(e) => setView(e.target.value)}
              data-testid="leads-view"
            >
              <option value="">{t('eke.leads.viewAll')}</option>
              <option value="orphaned">{t('eke.leads.viewOrphaned')}</option>
              <option value="archived">{t('eke.leads.viewArchived')}</option>
            </select>
          </div>
          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm" data-testid="project-leads-table">
              <caption className="sr-only">{t('admin.leads.title')}</caption>
              <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400 dark:border-slate-800">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    {t('admin.deletions.project')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('admin.leads.leads')}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    {t('admin.leads.members')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('admin.status')}
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {t('admin.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td className="px-4 py-4 text-slate-500" colSpan={5}>
                      {t('eke.leads.noMatch')}
                    </td>
                  </tr>
                )}
                {shown.map((p) => (
                  <tr
                    key={p.id}
                    data-testid={`lead-row-${p.id}`}
                    data-orphaned={p.orphaned ? 'true' : 'false'}
                    className={`border-b border-slate-100 last:border-0 dark:border-slate-800/60 ${
                      p.orphaned ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-400">{formatDateTime(p.createdAt)}</div>
                      {p.archivedAt && (
                        <span className="ap-archived-tag mt-1" data-testid={`archived-${p.id}`}>
                          {t('adp.archive.tag')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">
                      {p.leads.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        p.leads.map((l) => (
                          <span key={l.userId} className="mr-2 inline-block">
                            {l.name} <span className="text-slate-400">@{l.username}</span>
                          </span>
                        ))
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{p.memberCount}</td>
                    <td className="px-4 py-2.5">
                      {p.orphaned ? (
                        <Badge tone="warn" glyph="!" data-testid="orphan-badge">
                          {t('admin.leads.orphan')}
                        </Badge>
                      ) : (
                        <Badge tone="ok" glyph="✓">
                          {t('admin.leads.hasLead')}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Button
                        size="sm"
                        variant={p.orphaned ? 'primary' : 'secondary'}
                        onClick={() => setTarget(p)}
                        data-testid={`assign-lead-${p.id}`}
                      >
                        {p.orphaned ? t('admin.leads.assign') : t('admin.leads.addLead')}
                      </Button>{' '}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => (p.archivedAt ? unarchive(p) : setArchiving(p))}
                        data-testid={`archive-toggle-${p.id}`}
                      >
                        {p.archivedAt ? t('adp.archive.unarchive') : t('adp.archive.archive')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!loading && candidates.length === 0 && (
        <p className="text-[13px] text-slate-500 dark:text-slate-400" data-testid="leads-no-user">
          {t('admin.leads.noCandidates')}{' '}
          {onGoUsers && (
            <button
              type="button"
              className="font-semibold text-brand-600 hover:underline dark:text-brand-400"
              onClick={onGoUsers}
            >
              {t('admin.leads.goUsers')}
            </button>
          )}
        </p>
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
          onAssigned={() => {
            setTarget(null)
            reload()
          }}
        />
      )}
    </div>
  )
}
