// ============================================================================
//  MapFilter.jsx — "Süz" paneli (madde 6): bağ türü düğmeleri (haritanın açıklaması da budur:
//  her türün çizgi örneği) ve belge durumu düğmeleri (aria-pressed). Kapatılan tür / durum
//  haritada soluklaşır, kaybolmaz. Durum adres sorgusunda saklanır (çağıran yönetir).
// ============================================================================
import MapPopover from './MapPopover.jsx'
import { KINDS } from './mapMath.js'
import { filterActive } from './mapTools.js'

import { DASH } from '../../utils/documentRelations.js'
const chip =
  'ui-focus inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium'
const on = 'border-ui-accent/50 bg-ui-accent-soft text-ui-text'
const off = 'border-ui-line bg-ui-surface text-ui-text-3 line-through'

export default function MapFilter({
  t,
  filter,
  statuses,
  anchor,
  containerRef,
  onChange,
  onClose,
}) {
  const toggle = (field, value) => {
    const next = new Set(filter[field])
    if (next.has(value)) next.delete(value)
    else next.add(value)
    onChange({ ...filter, [field]: next })
  }
  return (
    <MapPopover
      anchor={anchor}
      containerRef={containerRef}
      width={300}
      estHeight={220}
      label={t('dmap.filter.title')}
      onClose={onClose}
      testId="dm-filter"
    >
      <p className="mb-1 text-xs font-semibold text-ui-text-3" id="dm-filter-kinds">
        {t('dmap.filter.kinds')}
      </p>
      <div role="group" aria-labelledby="dm-filter-kinds" className="mb-3 flex flex-wrap gap-1.5">
        {KINDS.map((k) => {
          const shown = !filter.kinds.has(k)
          return (
            <button
              key={k}
              type="button"
              aria-pressed={shown}
              onClick={() => toggle('kinds', k)}
              data-testid={`dm-filter-kind-${k}`}
              className={`${chip} ${shown ? on : off}`}
            >
              <svg
                width="22"
                height="6"
                aria-hidden="true"
                focusable="false"
                className={`dm-edge-kind-${k}`}
              >
                <path
                  d="M1 3 H21"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeDasharray={DASH[k]}
                />
              </svg>
              {t(`dmap.kind.${k}`)}
            </button>
          )
        })}
      </div>
      <p className="mb-1 text-xs font-semibold text-ui-text-3" id="dm-filter-status">
        {t('dmap.filter.statuses')}
      </p>
      <div role="group" aria-labelledby="dm-filter-status" className="mb-2 flex flex-wrap gap-1.5">
        {statuses.map((s) => {
          const shown = !filter.statuses.has(s)
          return (
            <button
              key={s}
              type="button"
              aria-pressed={shown}
              onClick={() => toggle('statuses', s)}
              data-testid={`dm-filter-status-${s}`}
              className={`${chip} ${shown ? on : off}`}
            >
              {t(`${s === 'in_review' ? 'spec.status' : 'docStage'}.${s}`)}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-ui-text-3">{t('dmap.filter.hint')}</p>
      {filterActive(filter) && (
        <button
          type="button"
          onClick={() => onChange({ kinds: new Set(), statuses: new Set() })}
          data-testid="dm-filter-reset"
          className="ui-focus mt-2 rounded px-1 text-xs font-semibold text-ui-accent-soft-fg underline"
        >
          {t('dmap.filter.reset')}
        </button>
      )}
    </MapPopover>
  )
}
