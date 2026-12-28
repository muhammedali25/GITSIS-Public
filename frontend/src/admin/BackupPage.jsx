// ============================================================================
//  BackupPage.jsx — Madde 41: yedekleme (yalnız admin).
//  • Belgelenmiş yedek komutu + BACKUP_DIR'deki son yedeklerin zamanı ve boyutu.
//  • "Şimdi yedek al" yalnız sunucuda PG_DUMP_PATH tanımlıysa görünür; dizin ve
//    dosya adı sunucuda belirlenir (istemci hiçbir yol göndermez). İlerleme yoklanır.
//  • Yedek dizini yokken Admin, yedeklerin başka bir sistemle alındığını bildirebilir. Durum
//    satırındaki uyarı bu beyanla kalkar.
//  • Geri yükleme arayüzde YOK: çalışan sunucunun veritabanını değiştirir; komut
//    ve gerekçesi gösterilir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import FormCard from '../components/common/FormCard.jsx'
import { FORM_GRID } from '../components/common/pageClasses.js'
import { Button } from '../components/ui/index.js'
import { useLang } from '../context/LanguageContext.jsx'
import { useConfirm } from '../hooks/useDialogs.jsx'
import { formatDateTime } from '../utils/format.js'
import {
  getBackupInfo,
  runBackupNow,
  setExternalBackup,
  plusErrorText,
} from './adminPlusService.js'
import { AdminCheck, AdminLoading, AdminNote } from './AdminParts.jsx'
import { formatBytes } from './SystemStatusPage.jsx'

const POLL_MS = 2000

const CODE =
  'block whitespace-pre-wrap rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 font-mono text-xs leading-5 text-ui-text [overflow-wrap:anywhere]'

export default function BackupPage() {
  const { t } = useLang()
  const { ask, dialog } = useConfirm()
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [declaring, setDeclaring] = useState(false)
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

  const declare = async (external) => {
    setDeclaring(true)
    setError('')
    try {
      setInfo(await setExternalBackup(external))
    } catch (e) {
      setError(plusErrorText(e, t, t('form.saveError')))
    } finally {
      setDeclaring(false)
    }
  }

  if (!info && !error) return <AdminLoading />
  const run = info?.run
  const declared = info?.external
  const declaredAt = declared && formatDateTime(declared.at)
  return (
    <div className="space-y-3" data-testid="backup-page">
      {error && (
        <AdminNote tone="err" role="alert">
          {error}
        </AdminNote>
      )}
      {info && (
        <>
          <FormCard
            id="ap-b-latest"
            title={t('adp.backup.latestTitle')}
            help={info.canRunNow ? t('adp.backup.runHint') : null}
            action={
              info.canRunNow && (
                <Button
                  variant="soft"
                  onClick={start}
                  disabled={starting || run?.running}
                  data-testid="backup-run"
                >
                  {run?.running ? t('adp.backup.running') : t('adp.backup.run')}
                </Button>
              )
            }
          >
            {!info.dirConfigured ? (
              <AdminNote tone={declared ? 'info' : 'warn'} inline data-testid="backup-no-dir">
                {t('adp.backup.noDir')}
              </AdminNote>
            ) : !info.dirReady ? (
              <AdminNote inline>{t('adp.backup.dirMissing')}</AdminNote>
            ) : info.files.length === 0 ? (
              <AdminNote inline>{t('adp.backup.none')}</AdminNote>
            ) : (
              <table
                className="w-full text-left text-[13px] text-ui-text-2"
                data-testid="backup-files"
              >
                <caption className="sr-only">{t('adp.backup.latestTitle')}</caption>
                <thead>
                  <tr className="h-9 border-b border-ui-line">
                    <th scope="col" className="pr-6 font-semibold">
                      {t('adp.backup.file')}
                    </th>
                    <th scope="col" className="w-44 pr-6 font-semibold">
                      {t('admin.date')}
                    </th>
                    <th scope="col" className="w-24 text-right font-semibold">
                      {t('adp.backup.size')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {info.files.map((f) => (
                    <tr key={f.name} className="h-11 border-t border-ui-line first:border-t-0">
                      <td className="pr-6 text-ui-text [overflow-wrap:anywhere]">{f.name}</td>
                      <td className="whitespace-nowrap pr-6 tabular-nums">
                        {formatDateTime(f.modifiedAt)}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        {formatBytes(f.size)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!info.dirConfigured && (
              <div className="flex flex-wrap items-center gap-x-6">
                <AdminCheck
                  data-testid="backup-external"
                  checked={Boolean(declared)}
                  aria-disabled={declaring}
                  aria-describedby={declared ? 'ap-b-external-by' : undefined}
                  onChange={(e) => !declaring && declare(e.target.checked)}
                >
                  {t('adp.backup.external')}
                </AdminCheck>
                {declared && (
                  <p id="ap-b-external-by" className="text-[13px] text-ui-text-3">
                    {declared.byName
                      ? t('adp.backup.externalBy', { name: declared.byName, at: declaredAt })
                      : t('adp.backup.externalAt', { at: declaredAt })}
                  </p>
                )}
              </div>
            )}
            {!info.canRunNow && info.dirConfigured && (
              <p className="text-[13px] text-ui-text-2">{t('adp.backup.noPgDump')}</p>
            )}
            {run?.startedAt && (
              <div className="space-y-2" aria-live="polite">
                <AdminNote
                  tone={run.running ? 'info' : run.ok ? 'ok' : 'err'}
                  inline
                  data-testid="backup-run-state"
                >
                  {run.running
                    ? t('adp.backup.stateRunning', {
                        file: run.file,
                        at: formatDateTime(run.startedAt),
                      })
                    : run.ok
                      ? t('adp.backup.stateOk', { file: run.file, size: formatBytes(run.size) })
                      : t('adp.backup.stateFailed', { file: run.file })}
                </AdminNote>
                {run.lines?.length > 0 && (
                  <pre className={`${CODE} max-h-48 overflow-auto`}>{run.lines.join('\n')}</pre>
                )}
              </div>
            )}
          </FormCard>

          <div className={FORM_GRID}>
            {[
              ['cmd', 'cmdIntro', info.commands.backup],
              ['restore', 'restoreWhy', info.commands.restore],
            ].map(([key, text, command]) => (
              <FormCard key={key} id={`ap-b-${key}`} title={t(`adp.backup.${key}Title`)}>
                <p className="flex-1 text-[13px] text-ui-text-2">
                  {t(`adp.backup.${text}`)}
                  {key === 'restore' && ` ${t('adp.backup.docs', { doc: info.commands.docs })}`}
                </p>
                <code className={CODE}>{command}</code>
              </FormCard>
            ))}
          </div>
        </>
      )}
      {dialog}
    </div>
  )
}
