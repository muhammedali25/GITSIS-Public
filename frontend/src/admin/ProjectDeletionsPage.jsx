// ============================================================================
//  ProjectDeletionsPage.jsx — Admin konsolu: silinen projelerin arsivi (BSL-26).
//  GET /api/admin/project-deletions: proje adi, silen (actorName), zaman ve
//  arsivlenen denetim satiri sayisi. Arsivlenmis denetim izi CSV / JSONL olarak
//  indirilir (indirme sistem denetimine yazilir).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { ADMIN_ICONS } from '../components/common/actionIcons.js'
import { Button, EmptyState } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import { downloadProjectDeletionAudit, listProjectDeletions } from '../services/adminService.js'
import { saveBlob } from '../utils/download.js'
import { formatDateTime } from '../utils/format.js'
import { AdminCount, AdminList, AdminNote } from './AdminParts.jsx'

export default function ProjectDeletionsPage() {
  const { t } = useLang()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await listProjectDeletions()
      setRows(Array.isArray(res) ? res : [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    reload()
  }, [reload])

  const download = async (row, format) => {
    setBusy(`${row.id}:${format}`)
    setError('')
    try {
      const { blob, filename } = await downloadProjectDeletionAudit(row.id, format)
      saveBlob(blob, filename)
    } catch (e) {
      setError(e.message || t('admin.deletions.downloadFailed'))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="gx-admin-page">
      <AdminCount unit="adp.count.projects" total={rows.length} />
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
      {loading && !rows.length ? (
        <p className="gx-wait px-4 text-[13px] text-ui-text-3">{t('admin.loading')}</p>
      ) : rows.length === 0 ? (
        !error && (
          <div className="card flex flex-1 items-center justify-center">
            <EmptyState
              icon={<ADMIN_ICONS.deletions size={32} />}
              title={t('admin.deletions.empty')}
            />
          </div>
        )
      ) : (
        <AdminList>
          <table className="gx-admin-table" data-testid="project-deletions-table">
            <caption className="sr-only">{t('admin.deletions.title')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('admin.deletions.project')}</th>
                <th scope="col" className="w-[26%]">
                  {t('audit.reason')}
                </th>
                <th scope="col">{t('admin.deletions.deletedBy')}</th>
                <th scope="col" className="w-40">
                  {t('admin.date')}
                </th>
                <th scope="col" className="w-36 text-right">
                  {t('admin.deletions.rows')}
                </th>
                <th scope="col" className="w-44">
                  <span className="sr-only">{t('admin.deletions.download')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="text-ui-text">{r.projectName}</td>
                  <td className="text-ui-text-2">{r.reason || '—'}</td>
                  <td className="text-ui-text-2">{r.actorName || '—'}</td>
                  <td className="whitespace-nowrap tabular-nums text-ui-text-2">
                    {formatDateTime(r.deletedAt)}
                  </td>
                  <td className="tabular-nums text-ui-text-2 lg:text-right">
                    {r.archivedAuditRows ?? 0}
                  </td>
                  <td data-side="">
                    <div className="flex items-center justify-end gap-1">
                      {['csv', 'jsonl'].map((f) => (
                        <Button
                          key={f}
                          variant="ghost"
                          title={t('admin.deletions.download')}
                          disabled={Boolean(busy)}
                          data-testid={`deletion-download-${f}`}
                          onClick={() => download(r, f)}
                        >
                          {f.toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </AdminList>
      )}
    </div>
  )
}
