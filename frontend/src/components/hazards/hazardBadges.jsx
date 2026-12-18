// ============================================================================
//  hazardBadges.jsx — Tehlike modülünün rozetleri: risk sınıfı (kabul edilebilirlikten türeyen tema tonu +
//  simge + sınıf adı; renk tek başına anlam taşımaz), tehlike durumu ve önlem doğrulama durumu.
//  Eski matris uyarısı (`matrixStale`): sınıf rozetinin yanında "!" simgesi ve açıklama.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import {
  acceptabilityStyle,
  classView,
  hazardStatusStyle,
  verificationStyle,
} from '../../utils/hazardUtils.js'

/** Sınıf rozeti: `riskClassKey` + `settings` (ad, ton, renk noktası) ya da `risk` (RiskView) ile. */
export function ClassBadge({
  classKey,
  settings = null,
  acceptability = null,
  label = null,
  ...rest
}) {
  const v = classView(settings, classKey)
  const st = settings ? v : { ...v, ...acceptabilityStyle(acceptability) }
  return (
    <Badge tone={st.tone} glyph={st.glyph} data-class={classKey} {...rest}>
      {st.color && (
        <span
          aria-hidden="true"
          className="inline-block h-2 w-2 rounded-full border border-ui-field/60"
          style={{ backgroundColor: st.color }}
        />
      )}
      {label || v.label || classKey}
    </Badge>
  )
}

/** Tehlikenin başlangıç / kalıntı riski (RiskView). Değerlendirilmediyse "—". */
export function RiskChip({ risk, settings = null, testId }) {
  const { t } = useLang()
  if (!risk)
    return (
      <span className="text-xs text-ui-text-3" data-testid={testId} data-class="">
        <span aria-hidden="true">—</span>
        <span className="sr-only">{t('hz.risk.notAssessed')}</span>
      </span>
    )
  const base = `${risk.severityLabel} / ${risk.probabilityLabel}`
  return (
    <span
      className="inline-flex items-center gap-1"
      data-testid={testId}
      data-class={risk.riskClass}
    >
      <ClassBadge
        classKey={risk.riskClass}
        settings={settings}
        acceptability={risk.acceptability}
        label={risk.riskClassLabel}
        title={base}
      />
      {risk.matrixStale && (
        <Badge tone="warn" glyph="!" title={t('hz.risk.staleHint')} data-testid="matrix-stale">
          {t('hz.risk.stale')}
        </Badge>
      )}
    </span>
  )
}

export function HazardStatusBadge({ status, ...rest }) {
  const { t } = useLang()
  const st = hazardStatusStyle(status)
  return (
    <Badge tone={st.tone} glyph={st.glyph} data-status={status} {...rest}>
      {t(`hz.status.${status}`)}
    </Badge>
  )
}

export function VerificationBadge({ state, ...rest }) {
  const { t } = useLang()
  const st = verificationStyle(state)
  return (
    <Badge tone={st.tone} glyph={st.glyph} data-verification={state} {...rest}>
      {t(`hz.verif.${state}`)}
    </Badge>
  )
}
