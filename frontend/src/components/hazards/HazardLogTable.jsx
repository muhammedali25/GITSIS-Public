// ============================================================================
//  HazardLogTable.jsx — Tehlike kütüğü tablosu (17 §12.2): kod, başlık, durum rozeti, başlangıç ve kalıntı
//  risk çipleri (sınıf rengi + simge + ad), sahip, önlem sayısı ve doğrulama durumu, emniyet seviyesi.
//  `compact` (panel açıkken): sahip / önlem / seviye sütunları gizlenir, durum başlığın altına iner.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { HazardStatusBadge, RiskChip, VerificationBadge } from './hazardBadges.jsx'
import { safetyLevelLabel } from '../../utils/hazardUtils.js'

export default function HazardLogTable({ rows, selectedId, onOpen, settings, compact = false }) {
  const { t, lang } = useLang()
  const showLevel =
    !compact && (settings?.safetyLevels?.length > 0 || rows.some((h) => h.safetyLevel))
  const levelName = (k) => {
    const l = settings?.safetyLevels?.find((x) => x.key === k)
    return l ? safetyLevelLabel(l, lang) : k || '—'
  }
  const th = 'px-3 py-1.5 font-semibold'
  return (
    <div className="overflow-x-auto rounded-md border border-ui-line">
      <table className="w-full text-[13px]" data-testid="hazard-table">
        <caption className="sr-only">{t('hz.title')}</caption>
        <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
          <tr>
            <th scope="col" className={th}>
              {t('hz.col.code')}
            </th>
            <th scope="col" className={th}>
              {t('hz.col.title')}
            </th>
            {!compact && (
              <th scope="col" className={th}>
                {t('hz.col.status')}
              </th>
            )}
            <th scope="col" className={th}>
              {t('hz.col.initial')}
            </th>
            <th scope="col" className={th}>
              {t('hz.col.residual')}
            </th>
            {!compact && (
              <>
                <th scope="col" className={th}>
                  {t('hz.col.owner')}
                </th>
                <th scope="col" className={th}>
                  {t('hz.col.mitigations')}
                </th>
              </>
            )}
            {showLevel && (
              <th scope="col" className={th}>
                {t('hz.col.level')}
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-ui-line">
          {rows.map((h) => (
            <tr
              key={h.id}
              data-testid="hazard-row"
              data-code={h.code}
              aria-selected={selectedId === h.id}
              className={selectedId === h.id ? 'bg-ui-accent-soft/40' : ''}
            >
              <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs font-semibold">
                {h.code}
              </td>
              <td className="max-w-[22rem] px-3 py-1.5">
                <button
                  type="button"
                  className="ui-focus block max-w-full truncate text-left font-semibold text-ui-accent-soft-fg hover:underline"
                  title={h.title}
                  onClick={() => onOpen(h.id)}
                  data-testid="hazard-open"
                >
                  {h.title}
                </button>
                {compact && (
                  <span className="mt-0.5 block">
                    <HazardStatusBadge status={h.status} />
                  </span>
                )}
              </td>
              {!compact && (
                <td className="px-3 py-1.5">
                  <HazardStatusBadge status={h.status} />
                </td>
              )}
              <td className="px-3 py-1.5">
                <RiskChip risk={h.initial} settings={settings} testId="row-initial" />
              </td>
              <td className="px-3 py-1.5">
                <RiskChip risk={h.residual} settings={settings} testId="row-residual" />
              </td>
              {!compact && (
                <>
                  <td className="whitespace-nowrap px-3 py-1.5 text-ui-text-2">
                    {h.ownerName || '—'}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="tabular-nums text-ui-text-2" data-testid="row-mitigations">
                        {h.mitigations}
                      </span>
                      <VerificationBadge state={h.mitigationVerification} />
                    </span>
                  </td>
                </>
              )}
              {showLevel && (
                <td className="px-3 py-1.5 text-ui-text-2">{levelName(h.safetyLevel)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
