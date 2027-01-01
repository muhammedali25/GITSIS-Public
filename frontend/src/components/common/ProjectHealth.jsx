// ============================================================================
//  ProjectHealth.jsx — Proje sağlığı halkası: onaylı (doğrulanan) · bekleyen · açık eksik
//  (testi olmayan ya da başarısız). Renk tek başına değil: üç sayı ve ad yazılıdır, halka
//  için ayrıca erişilebilir metin verilir. Veri: utils/verification.js `summarizeVerification`.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import Ring from '../ui/Ring.jsx'
import { VERIFICATION } from '../../utils/verification.js'
import { formatPercent } from '../../utils/percent.js'

/** summarizeVerification çıktısından üç sayı. */
export function healthCounts(ver) {
  const c = ver?.counts || {}
  return {
    total: ver?.total || 0,
    approved: c[VERIFICATION.VERIFIED] || 0,
    pending: c[VERIFICATION.PENDING] || 0,
    gaps: (c[VERIFICATION.UNVERIFIABLE] || 0) + (c[VERIFICATION.FAILED] || 0),
  }
}

export default function ProjectHealth({ ver, className = '' }) {
  const { t } = useLang()
  const h = healthCounts(ver)
  const pct = h.total ? Math.round((h.approved / h.total) * 100) : 0
  const tone = pct >= 80 ? 'ok' : pct >= 50 ? 'warn' : 'err'
  return (
    <section
      data-testid="project-health"
      aria-label={t('ovv.health.title')}
      className={`card flex items-center gap-4 p-5 ${className}`}
    >
      <Ring
        value={h.approved}
        max={h.total}
        size={72}
        tone={tone}
        testId="project-health-ring"
        label={t('ovv.health.aria', { pct, a: h.approved, p: h.pending, g: h.gaps })}
      >
        {h.total ? formatPercent(pct) : '–'}
      </Ring>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-ui-text">{t('ovv.health.title')}</h3>
        {h.total === 0 ? (
          <p className="text-xs text-ui-text-3">{t('ovv.health.empty')}</p>
        ) : (
          <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-3 text-xs text-ui-text-2">
            <dt>{t('ovv.health.approved')}</dt>
            <dd className="font-bold tabular-nums text-ui-text" data-testid="health-approved">
              {h.approved}
            </dd>
            <dt>{t('ovv.health.pending')}</dt>
            <dd className="font-bold tabular-nums text-ui-text" data-testid="health-pending">
              {h.pending}
            </dd>
            <dt>{t('ovv.health.open')}</dt>
            <dd className="font-bold tabular-nums text-ui-text" data-testid="health-gaps">
              {h.gaps}
            </dd>
          </dl>
        )}
      </div>
    </section>
  )
}
