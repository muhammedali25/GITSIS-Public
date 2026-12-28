// ============================================================================
//  MapZoom.jsx — Harita ile Ürün Ağacı'nın ortak yakınlaştırma grubu: yakınlaştır, uzaklaştır,
//  yüzde (basınca %100), tümünü göster. Sağ altta durur; eni altındaki küçük haritanın eni,
//  boyu üst satırın boyudur. Düğmelerin adı ipucundadır.
//  `percentRef`: tuval yüzdeyi yeniden çizmeden yazıyorsa (`zoomText`) yazının öğesi.
// ============================================================================
import { MAX_ZOOM, MIN_ZOOM } from './engine/index.js'
import { IconFit, IconMinus, IconPlus } from '../common/Icons.jsx'

/** Ölçeğin yazısı: Türkçede %82, İngilizcede 82%. */
export function zoomText(scale, lang) {
  const n = scale < 0.01 ? '<1' : Math.round(scale * 100)
  return lang === 'en' ? `${n}%` : `%${n}`
}

export default function MapZoom({
  t,
  lang,
  scale,
  percentRef,
  onZoomIn,
  onZoomOut,
  onReset,
  onFit,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
  prefix = 'dm',
  labels = {},
}) {
  const actions = [
    [`${prefix}-zoom-in`, labels.in || t('dmap.toolbar.zoomIn'), IconPlus, onZoomIn, scale >= max],
    [
      `${prefix}-zoom-out`,
      labels.out || t('dmap.toolbar.zoomOut'),
      IconMinus,
      onZoomOut,
      scale <= min,
    ],
    [`${prefix}-zoom-reset`, labels.reset || t('dmap.toolbar.zoomReset'), null, onReset, false],
    [`${prefix}-fit`, labels.fit || t('dmap.toolbar.fit'), IconFit, onFit, false],
  ]
  return (
    <div
      role="group"
      aria-label={labels.group || t('dmap.zoom.label')}
      data-testid={`${prefix}-zoom`}
      onPointerDown={(e) => e.stopPropagation()}
      className="gx-map-zoom pointer-events-auto grid h-9 w-44 grid-cols-4 rounded-lg border border-ui-line bg-ui-surface shadow-e2"
    >
      {actions.map(([testId, label, Icon, onClick, disabled]) => (
        <button
          key={testId}
          type="button"
          // Yüzde kendi yazısıyla okunur, ne yapacağı ipucundadır.
          aria-label={Icon ? label : undefined}
          title={label}
          disabled={disabled}
          onClick={onClick}
          data-testid={testId}
          className="ui-focus flex min-w-0 items-center justify-center rounded-[inherit] text-[13px] font-medium tabular-nums text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text disabled:cursor-not-allowed disabled:opacity-50"
        >
          {Icon ? <Icon size={16} /> : <span ref={percentRef}>{zoomText(scale, lang)}</span>}
        </button>
      ))}
    </div>
  )
}
