import HeadingHelp from '../../../components/common/HeadingHelp.jsx'
// ============================================================================
//  JobQueue.jsx — Dış sistem iş kuyruğu görünümü (18 §5; yalnız proje lideri): bekleyen / başarısız (hata aldı,
//  geri çekilmeyle yeniden denenecek) / ölü (kalıcı hata ya da deneme sınırı) / tamamlanan işler; ölü işler
//  "Yeniden dene" ile kuyruğa alınır (409 JOB_NOT_DEAD). Hata metni düz metindir; ham dış yanıt istemciye gelmez.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button, Tabs, tabPanelProps } from '../../../components/ui/index.js'
import { listJobs, retryJob } from '../../../services/integrationService.js'
import { JOB_GROUPS, groupJobs, integrationErrorText } from '../../../utils/integrationUtils.js'
import { formatDateTime } from '../../../utils/format.js'
import { errorKeyForCode } from '../../../utils/errors.js'

const GROUP_TONE = { pending: 'info', failed: 'warn', dead: 'err', done: 'ok' }
const GROUP_GLYPH = { pending: '⟳', failed: '!', dead: '✕', done: '✓' }

export default function JobQueue({ projectId, entityLabel }) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, jobs: [], error: '' })
  const [group, setGroup] = useState('pending')
  const [busyId, setBusyId] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await listJobs(projectId)
      setState({ loading: false, jobs: r?.data || [], error: '' })
    } catch (e) {
      setState({
        loading: false,
        jobs: [],
        error: integrationErrorText(e, t, t('int.jobs.loadError')),
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])

  const groups = useMemo(() => groupJobs(state.jobs), [state.jobs])
  const rows = groups[group]
  const retry = async (j) => {
    setBusyId(j.id)
    setNotice('')
    try {
      await retryJob(projectId, j.id)
      setNotice(t('int.jobs.retried'))
      await load()
    } catch (e) {
      setNotice(integrationErrorText(e, t, t('form.saveError')))
      if (e?.code === 'JOB_NOT_DEAD') await load()
    } finally {
      setBusyId('')
    }
  }

  return (
    <section className="card p-4 space-y-3" aria-labelledby="jobs-h" data-testid="job-queue">
      <div className="flex flex-wrap items-center gap-2">
        <HeadingHelp title={t('int.jobs.title')} help={t('int.jobs.intro')}>
          <h3 id="jobs-h" className="text-sm font-bold text-ui-text">
            {t('int.jobs.title')}
          </h3>
        </HeadingHelp>
        <Button size="sm" onClick={load} data-testid="jobs-reload">
          {t('int.jobs.reload')}
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="text-[13px] text-ui-err" data-testid="jobs-error">
          {state.error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="text-[13px] font-medium text-ui-text-2"
          data-testid="jobs-notice"
        >
          {notice}
        </p>
      )}
      <Tabs
        idPrefix="jobs"
        ariaLabel={t('int.jobs.title')}
        value={group}
        onChange={setGroup}
        testIdPrefix="jobs-tab-"
        tabs={JOB_GROUPS.map((g) => ({
          key: g,
          label: `${t(`int.jobs.group.${g}`)} (${groups[g].length})`,
        }))}
      />
      <div {...tabPanelProps('jobs', group)}>
        {rows.length === 0 ? (
          <p className="py-3 text-[13px] text-ui-text-3" data-testid="jobs-empty">
            {state.loading ? t('app.loading') : t('int.jobs.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-ui-line">
            <table className="w-full min-w-[640px] text-left text-[13px]" data-testid="jobs-table">
              <caption className="sr-only">{t(`int.jobs.group.${group}`)}</caption>
              <thead className="bg-ui-surface-2 text-xs font-bold uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th scope="col" className="px-2 py-1.5">
                    {t('int.jobs.col.kind')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('int.jobs.col.status')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('int.jobs.col.attempts')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('int.jobs.col.next')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('int.jobs.col.error')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    <span className="sr-only">{t('int.jobs.col.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {rows.map((j) => (
                  <tr key={j.id} data-testid="job-row" data-status={j.status} className="align-top">
                    <td className="px-2 py-1.5 font-semibold">
                      {t(`int.job.kind.${j.kind}`)}
                      {j.entityType && entityLabel && (
                        <span className="block text-xs font-normal text-ui-text-3">
                          {entityLabel(j.entityType, j.entityId)}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge tone={GROUP_TONE[group]} glyph={GROUP_GLYPH[group]}>
                        {t(`int.job.status.${j.status}`)}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">{j.attempts}</td>
                    <td className="px-2 py-1.5">
                      {j.status === 'done'
                        ? formatDateTime(j.doneAt)
                        : formatDateTime(j.nextAttemptAt)}
                    </td>
                    <td className="px-2 py-1.5 text-[12px]" data-testid="job-error">
                      {j.lastErrorCode && (
                        <span className="block font-semibold">
                          {errorKeyForCode(j.lastErrorCode)
                            ? t(errorKeyForCode(j.lastErrorCode))
                            : j.lastErrorCode}
                        </span>
                      )}
                      {j.lastError && <span className="block text-ui-text-3">{j.lastError}</span>}
                      {!j.lastErrorCode && !j.lastError && '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {j.status === 'dead' && (
                        <Button
                          size="sm"
                          onClick={() => retry(j)}
                          loading={busyId === j.id}
                          data-testid="job-retry"
                        >
                          {t('int.jobs.retry')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
