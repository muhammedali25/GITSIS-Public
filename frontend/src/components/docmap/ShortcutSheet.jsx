// ============================================================================
//  ShortcutSheet.jsx — Haritanın görünür kısayol listesi (madde 10): "?" düğmesi ya da `?` tuşu.
//  Fare, dokunmatik ve klavye hareketleri tek kısa listede. Genel kısayol penceresine de aynı
//  anahtarlarla bir "Belge haritası" grubu eklenir (components/shell/shortcuts.js).
// ============================================================================
import MapPopover from './MapPopover.jsx'
import { mapModifier } from './mapText.js'

/** [etiket anahtarı, tuş/hareket metni (anahtar ya da düz metin)] */
export const MAP_GESTURES = [
  ['dmap.sc.pan', 'dmap.sc.panKeys'],
  ['dmap.sc.zoom', 'dmap.sc.zoomKeys'],
  ['dmap.sc.select', 'dmap.sc.selectKeys'],
  ['dmap.sc.marquee', 'dmap.sc.marqueeKeys'],
  ['dmap.sc.all', 'Ctrl + A'],
  ['dmap.sc.move', 'dmap.sc.moveKeys'],
  ['dmap.sc.undo', 'Ctrl + Z'],
  ['dmap.sc.redo', 'Ctrl + Y · Ctrl + Shift + Z'],
  ['dmap.sc.find', 'Ctrl + F'],
  ['dmap.sc.link', 'dmap.sc.linkKeys'],
  ['dmap.sc.open', 'dmap.sc.openKeys'],
  ['dmap.sc.menu', 'dmap.sc.menuKeys'],
  ['dmap.sc.full', 'F'],
  ['dmap.sc.help', '?'],
  ['dmap.sc.esc', 'Esc'],
]

export default function ShortcutSheet({ t, anchor, containerRef, onClose, readOnly = false }) {
  const modifier = mapModifier(t)
  const editOnly = new Set(['dmap.sc.move', 'dmap.sc.undo', 'dmap.sc.redo', 'dmap.sc.link'])
  const rows = MAP_GESTURES.filter(([k]) => !readOnly || !editOnly.has(k))
  return (
    <MapPopover
      anchor={anchor}
      containerRef={containerRef}
      width={420}
      estHeight={420}
      label={t('dmap.sc.title')}
      onClose={onClose}
      testId="dm-shortcuts"
    >
      <p className="mb-2 text-[15px] font-semibold">{t('dmap.sc.title')}</p>
      <dl className="space-y-1 text-xs">
        {rows.map(([label, keys]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="shrink-0 text-ui-text">{t(label)}</dt>
            <dd className="text-right text-ui-text-2">
              {(keys.startsWith('dmap.') ? t(keys) : keys).replaceAll('Ctrl', modifier)}
            </dd>
          </div>
        ))}
      </dl>
    </MapPopover>
  )
}
