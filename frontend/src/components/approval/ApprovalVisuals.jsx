// ============================================================================
//  ApprovalVisuals.jsx — onay ve ayıklama ekranlarının küçük görsel parçaları (mühür rozeti,
//  güven çubuğu, içerik rozeti).
//  Hareketlerin hepsi index.css bölüm 8 sınıflarıdır (prefers-reduced-motion'a uyar);
//  anlam renge ek olarak metin/simgeyle de verilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { formatPercent } from '../../utils/percent.js'
import { IconLock } from '../common/Icons.jsx'
import Meter from '../ui/Meter.jsx'

/** 27: mühürlü (onayla kilitlenmiş) kayıt rozeti. */
export function SealedBadge() {
  const { t } = useLang()
  return (
    <span
      data-testid="sealed-badge"
      title={t('apv.sealed.hint')}
      className="inline-flex items-center gap-1 rounded-full border border-ui-ok px-2 py-0.5 text-xs font-semibold text-ui-ok"
    >
      <IconLock size={12} />
      {t('apv.sealed')}
    </span>
  )
}

/** 32: güvenin mini yatay çubuğu (0..1). Sayı yanında ayrıca yazılır. */
export function ConfidenceBar({ value }) {
  const { t } = useLang()
  const pct = Math.max(0, Math.min(100, Math.round((value || 0) * 100)))
  const tone = pct >= 80 ? 'bg-ui-ok' : pct >= 50 ? 'bg-ui-warn' : 'bg-ui-err'
  return (
    <Meter
      as="span"
      value={pct}
      label={t('chain.ing.confidence')}
      valueText={formatPercent(pct)}
      data-testid="confidence-bar"
      data-pct={pct}
      className="inline-block h-1 w-10 bg-ui-line align-middle"
      fill={tone}
    />
  )
}

/** 34: tablo/görsel içeren kayıt için küçük rozet. */
export function ContentBadge({ tables = 0, images = 0 }) {
  const { t } = useLang()
  if (!(tables > 0) && !(images > 0)) return null
  const key = tables > 0 && images > 0 ? 'both' : tables > 0 ? 'table' : 'image'
  return (
    <span
      data-testid="content-badge"
      data-kind={key}
      title={t(`apv.content.${key}`)}
      className="inline-flex items-center gap-1 rounded border border-ui-line px-1 text-xs text-ui-text-2"
    >
      <span aria-hidden="true">
        {tables > 0 ? '▦' : ''}
        {images > 0 ? '▣' : ''}
      </span>
      <span className="sr-only">{t(`apv.content.${key}`)}</span>
    </span>
  )
}
