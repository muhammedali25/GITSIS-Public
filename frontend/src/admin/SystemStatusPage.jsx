// ============================================================================
//  SystemStatusPage.jsx — Madde 40: sistem durumu (yalnız admin).
//  Her satır yeşil / sarı / kırmızı + tek satır ipucu. "Bağlantıları sına" SMTP ve
//  LDAP sunucularına kısa bir TCP denemesi yapar (en çok birkaç saniye).
//  Uç: GET /api/admin/system-status — yanıt yol, bağlantı metni, parola içermez.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { themed } from '../components/common/actionIcons.js'
import { IconAlert, IconCheck } from '../components/common/Icons.jsx'
import { Button } from '../components/ui/index.js'
import { formatDateTime, formatNumber } from '../utils/format.js'
import { getSystemStatus, plusErrorText } from './adminPlusService.js'
import { AdminLoading, AdminNote } from './AdminParts.jsx'
import { IconPlug } from './adminGlyphs.jsx'
import AdminSlot from './AdminSlot.jsx'
import { formatPercent } from '../utils/percent.js'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'
import { useThemeTraits } from '../utils/themeTraits.js'

export function formatBytes(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = Number(n)
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : formatNumber(v.toFixed(1))} ${units[i]}`
}

export function formatUptime(sec, t) {
  const s = Math.max(0, Number(sec) || 0)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d ? t('adp.status.uptimeD', { d, h }) : t('adp.status.uptimeH', { h, m })
}

/** L11: son yedeğin yaşı (saat): 48 saatten azsa saat, değilse gün. */
export function backupAgeText(ageHours, t) {
  const h = Number(ageHours)
  if (ageHours === null || ageHours === undefined || !Number.isFinite(h)) return '—'
  if (h < 48) return t('adp.status.v.backupAgeH', { n: Math.max(0, Math.round(h)) })
  return t('adp.status.v.backupAgeD', { n: Math.floor(h / 24) })
}

/** Satır değeri (makine verisi) -> okunur tek satır. */
function valueText(line, t) {
  const v = line.value || {}
  switch (line.key) {
    case 'database':
      return t('adp.status.v.database', { ms: v.latencyMs ?? '—' })
    case 'migrations':
      return v.tracked === false
        ? t('adp.status.v.migrationsUntracked', { known: v.known })
        : t('adp.status.v.migrations', { applied: v.applied, pending: v.pending, failed: v.failed })
    case 'version':
      return t('adp.status.v.version', {
        version: v.version || '—',
        node: v.node || '—',
        uptime: formatUptime(v.uptimeSec, t),
      })
    case 'storage':
      return t('adp.status.v.storage', {
        db: formatBytes(v.dbBytes),
        docs: formatBytes(v.documentBytes),
        free:
          v.diskFreePct === null || v.diskFreePct === undefined
            ? '—'
            : formatPercent(formatNumber(v.diskFreePct)),
      })
    case 'smtp':
    case 'ldap':
      return !v.configured
        ? t('adp.status.v.notConfigured')
        : v.reachable === true
          ? t('adp.status.v.reachable')
          : v.reachable === false
            ? t('adp.status.v.unreachable')
            : t('adp.status.v.configured') +
              (line.key === 'smtp' && v.deadMail
                ? ` · ${t('adp.status.v.dead', { n: v.deadMail })}`
                : '')
    case 'jobs':
      return v.lastRunAt
        ? t('adp.status.v.jobs', {
            at: formatDateTime(v.lastRunAt),
            failed: v.failedJobs24h,
            stale: v.staleQueued,
          })
        : t('adp.status.v.jobsNever')
    case 'locked':
      return t('adp.status.v.locked', { users: v.lockedAccounts, logins: v.lockedLogins })
    case 'backup':
      if (v.external) return t('adp.status.v.backupExternal')
      if (!v.configured) return t('adp.status.v.backupOff')
      return v.lastBackupAt
        ? t('adp.status.v.backup', {
            at: formatDateTime(v.lastBackupAt),
            age: backupAgeText(v.ageHours, t),
          })
        : t('adp.status.v.backupNone')
    default:
      return ''
  }
}

const PlugIcon = themed(null, IconPlug)

// Olağan durum sakindir, göze çarpması gereken farklı olandır.
const LEVEL_COLOR = { ok: 'text-ui-text-3', warn: 'text-ui-warn', error: 'text-ui-err' }
const LEVEL_KEY = { ok: 'adp.status.ok', warn: 'adp.status.warn', error: 'adp.status.error' }

export default function SystemStatusPage({ onShowLocked }) {
  const { t } = useLang()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [probing, setProbing] = useState(false)
  const [error, setError] = useState('')

  const [refreshed, fireRefreshed] = useOutcomeSignal()
  const { glyphs } = useThemeTraits()
  const load = useCallback(
    async (probe = false) => {
      if (probe) setProbing(true)
      else setLoading(true)
      setError('')
      try {
        setData(await getSystemStatus(probe))
        return true
      } catch (e) {
        setError(plusErrorText(e, t, t('adp.status.failed')))
        return false
      } finally {
        setLoading(false)
        setProbing(false)
      }
    },
    [t],
  )

  useEffect(() => {
    load(false)
  }, [load])

  return (
    <div className="space-y-3" data-testid="system-status">
      <AdminSlot name="count">
        <span className="gx-page-count whitespace-nowrap text-[13px] tabular-nums text-ui-text-2 max-sm:hidden">
          {data ? t('adp.status.generated', { at: formatDateTime(data.generatedAt) }) : ''}
        </span>
      </AdminSlot>
      <AdminSlot name="action">
        <Button data-icon-only="" onClick={() => load(true)} disabled={loading} loading={probing}>
          <PlugIcon size={17} />
          {probing ? t('adp.status.probing') : t('adp.status.probe')}
        </Button>
        <Button
          data-icon-only=""
          onClick={async () => fireRefreshed(await load(false))}
          disabled={loading || probing}
        >
          {glyphs && <OutcomeIcon an="yenile" signal={refreshed} size={17} />}
          {t('adp.status.refresh')}
        </Button>
      </AdminSlot>
      {error && (
        <AdminNote tone="err" role="alert">
          {error}
        </AdminNote>
      )}
      {loading && !data ? (
        <AdminLoading />
      ) : data ? (
        <ul className="card divide-y divide-ui-line px-4" aria-label={t('adp.status.title')}>
          {data.lines.map((l) => {
            const Icon = l.level === 'ok' ? IconCheck : IconAlert
            return (
              <li
                key={l.key}
                className="grid min-h-11 grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 py-2.5 text-[13px] leading-5 text-ui-text-2 lg:grid-cols-[1rem_9rem_minmax(0,1fr)_minmax(0,1fr)]"
                data-testid={`status-${l.key}`}
                data-level={l.level}
              >
                <span
                  className={`flex h-5 items-center ${LEVEL_COLOR[l.level] || 'text-ui-warn'}`}
                  role="img"
                  aria-label={t(LEVEL_KEY[l.level] || 'adp.status.warn')}
                >
                  <Icon size={16} />
                </span>
                <span className="text-ui-text">{t(`adp.status.k.${l.key}`)}</span>
                <span className="max-lg:col-start-2">
                  {l.key === 'locked' && onShowLocked ? (
                    <button
                      type="button"
                      className="ui-focus rounded text-left text-ui-accent hover:underline"
                      aria-label={t('eke.status.showLocked')}
                      onClick={onShowLocked}
                      data-testid="status-locked-link"
                    >
                      {valueText(l, t)}
                    </button>
                  ) : (
                    valueText(l, t)
                  )}
                </span>
                <span className="max-lg:col-start-2">
                  {t(`adp.status.h.${l.key}.${l.hint}`, {
                    h: l.value?.staleAfterHours ?? '',
                  })}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
