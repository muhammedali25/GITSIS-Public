// ============================================================================
//  BackupPage.jsx — Madde 41: yedekleme (yalnız admin).
//  • Belgelenmiş yedek komutu + BACKUP_DIR'deki son yedeklerin zamanı ve boyutu.
//  • "Şimdi yedek al" yalnız sunucuda PG_DUMP_PATH tanımlıysa görünür; dizin ve
//    dosya adı sunucuda belirlenir (istemci hiçbir yol göndermez). İlerleme yoklanır.
//  • Geri yükleme arayüzde YOK: çalışan sunucunun veritabanını değiştirir; komut
//    ve gerekçesi gösterilir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { formatDateTime } from '../utils/format.js'
import { getBackupInfo, runBackupNow, plusErrorText } from './adminPlusService.js'
import { formatBytes } from './SystemStatusPage.jsx'
import '../styles/admin-plus.css'

const POLL_MS = 2000

export default function BackupPage() {
  const { t } = useLang()
  const { ask, dialog } = useConfirm()
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const timer = useRef(null)

  const load = useCallback(async () => {
    try {
      const v = await getBackupInfo()
      setInfo(v)
      setError('')
      return v
    } catch (e) {
      setError(plusErrorText(e, t, t('adp.backup.failed')))
      return null
    }
  }, [t])

  // Yedek sürerken durum düzenli yoklanır; bitince durur. Tek bir yoklama hatası yoklamayı
  // durdurmaz: son bilinen durum "sürüyor" ise yeniden denenir (ekran "sürüyor"da takılmasın).
  const lastRunning = useRef(false)
  useEffect(() => {
    let alive = true
    const tick = async () => {
      const v = await load()
      if (v) lastRunning.current = Boolean(v.run?.running)
      if (alive && lastRunning.current) timer.current = setTimeout(tick, POLL_MS)
    }
    tick()
    return () => {
      alive = false
      clearTimeout(timer.current)
    }
  }, [load, info?.run?.running])

  const start = async () => {
    const ok = await ask({
      title: t('adp.backup.confirmTitle'),
      message: t('adp.backup.confirm'),
      confirmLabel: t('adp.backup.run'),
      tone: 'primary',
    })
    if (!ok) return
    setStarting(true)
    setError('')
    try {
      await runBackupNow()
      await load()
    } catch (e) {
      setError(plusErrorText(e, t, t('adp.backup.failed')))
    } finally {
      setStarting(false)
    }
  }

  if (!info && !error)
    return (
      <div className="card text-sm text-slate-500" role="status">
        {t('admin.loading')}
      </div>
    )
  const run = info?.run
  return (
    <div className="space-y-4" data-testid="backup-page">
      {error && (
        <div role="alert" className="ap-note ap-note--error">
          {error}
        </div>
      )}
      {info && (
        <>
          <section className="card space-y-3" aria-labelledby="ap-b-latest">
            <h2 id="ap-b-latest" className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {t('adp.backup.latestTitle')}
            </h2>
            {!info.dirConfigured ? (
              <div className="ap-note ap-note--warn" data-testid="backup-no-dir">
                {t('adp.backup.noDir')}
              </div>
            ) : !info.dirReady ? (
              <div className="ap-note ap-note--warn">{t('adp.backup.dirMissing')}</div>
            ) : info.files.length === 0 ? (
              <div className="ap-note ap-note--warn">{t('adp.backup.none')}</div>
            ) : (
              <table className="w-full text-sm" data-testid="backup-files">
                <caption className="sr-only">{t('adp.backup.latestTitle')}</caption>
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <tr>
                    <th scope="col" className="py-2 pr-4">
                      {t('adp.backup.file')}
                    </th>
                    <th scope="col" className="py-2 pr-4">
                      {t('admin.date')}
                    </th>
                    <th scope="col" className="py-2 text-right">
                      {t('adp.backup.size')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {info.files.map((f) => (
                    <tr key={f.name} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-2 pr-4 font-mono text-xs">{f.name}</td>
                      <td className="py-2 pr-4">{formatDateTime(f.modifiedAt)}</td>
                      <td className="py-2 text-right tabular-nums">{formatBytes(f.size)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {info.canRunNow ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={start}
                  disabled={starting || run?.running}
                  data-testid="backup-run"
                >
                  {run?.running ? t('adp.backup.running') : t('adp.backup.run')}
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t('adp.backup.runHint')}
                </span>
              </div>
            ) : (
              info.dirConfigured && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('adp.backup.noPgDump')}
                </p>
              )
            )}
            {run?.startedAt && (
              <div className="space-y-2" aria-live="polite">
                <p className="text-sm" data-testid="backup-run-state">
                  {run.running
                    ? t('adp.backup.stateRunning', {
                        file: run.file,
                        at: formatDateTime(run.startedAt),
                      })
                    : run.ok
                      ? t('adp.backup.stateOk', { file: run.file, size: formatBytes(run.size) })
                      : t('adp.backup.stateFailed', { file: run.file })}
                </p>
                {run.lines?.length > 0 && (
                  <pre className="ap-code ap-progress">{run.lines.join('\n')}</pre>
                )}
              </div>
            )}
          </section>

          <section className="card space-y-2" aria-labelledby="ap-b-cmd">
            <h2 id="ap-b-cmd" className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {t('adp.backup.cmdTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('adp.backup.cmdIntro')}</p>
            <code className="ap-code">{info.commands.backup}</code>
          </section>

          <section className="card space-y-2" aria-labelledby="ap-b-restore">
            <h2 id="ap-b-restore" className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {t('adp.backup.restoreTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {t('adp.backup.restoreWhy')}
            </p>
            <code className="ap-code">{info.commands.restore}</code>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('adp.backup.docs', { doc: info.commands.docs })}
            </p>
          </section>
        </>
      )}
      {dialog}
    </div>
  )
}
