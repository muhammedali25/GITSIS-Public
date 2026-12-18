// ============================================================================
//  ProjectDeletionsPage.jsx — Admin konsolu: silinen projelerin arsivi (BSL-26).
//  GET /api/admin/project-deletions: proje adi, silen (actorName), zaman ve
//  arsivlenen denetim satiri sayisi. Arsivlenmis denetim izi CSV / JSONL olarak
//  indirilir (indirme sistem denetimine yazilir).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { downloadProjectDeletionAudit, listProjectDeletions } from '../services/adminService.js'
import { saveBlob } from '../utils/download.js'
import { formatDateTime } from '../utils/format.js'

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
    <div className="space-y-4">
      <p className="text-sm text-slate-500">{t('admin.deletions.hint')}</p>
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
      {loading ? (
        <div className="card text-sm text-slate-500">{t('admin.loading')}</div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm" data-testid="project-deletions-table">
            <caption className="sr-only">{t('admin.deletions.title')}</caption>
            <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400 dark:border-slate-800">
              <tr>
                <th scope="col" className="px-4 py-3">
                  {t('admin.deletions.project')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.deletions.deletedBy')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.date')}
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  {t('admin.deletions.rows')}
                </th>
                <th scope="col" className="px-4 py-3">
                  {t('admin.deletions.download')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td className="px-4 py-4 text-slate-400" colSpan={5}>
                    {t('admin.deletions.empty')}
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                >
                  <td className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-200">
                    {r.projectName}
                    {r.reason && (
                      <div className="text-xs font-normal text-slate-400">{r.reason}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                    {r.actorName || '—'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                    {formatDateTime(r.deletedAt)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {r.archivedAuditRows ?? 0}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {['csv', 'jsonl'].map((f) => (
                      <button
                        key={f}
                        type="button"
                        className="btn-secondary btn-sm mr-2"
                        disabled={Boolean(busy)}
                        data-testid={`deletion-download-${f}`}
                        onClick={() => download(r, f)}
                      >
                        {f.toUpperCase()}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
