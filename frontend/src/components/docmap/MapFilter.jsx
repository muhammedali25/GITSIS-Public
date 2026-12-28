// ============================================================================
//  MapFilter.jsx — "Süz" paneli (madde 6): bağ türleri (çizgi örneğiyle; haritanın açıklaması da
//  budur) ve doküman durumları, onay işaretli iki grup. Kapatılan tür / durum haritada soluklaşır,
//  kaybolmaz. Durum adres sorgusunda saklanır (çağıran yönetir).
// ============================================================================
import MapPopover from './MapPopover.jsx'
import { KINDS } from './mapMath.js'
import { filterActive } from './mapTools.js'
import {
  IconCheck,
  IconCheckCircle,
  IconComment,
  IconEdit,
  IconEye,
  IconHistory,
  IconLock,
  IconReset,
  IconShield,
  IconXCircle,
} from '../common/Icons.jsx'
import { DASH } from '../../utils/documentRelations.js'

// Durum rozetindeki simgeler (StageBadge.jsx).
const STAGE_ICONS = {
  draft: IconEdit,
  review: IconEye,
  reviewed: IconCheck,
  control: IconShield,
  checked: IconCheckCircle,
  approval: IconHistory,
  approved: IconCheckCircle,
  published: IconLock,
  obsolete: IconXCircle,
}
const ROW = 'ui-focus flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]'

function Row({ shown, sample, label, onClick, testId }) {
  return (
    <button
      type="button"
      aria-pressed={shown}
      onClick={onClick}
      data-testid={testId}
      className={`${ROW} hover:bg-ui-surface-3 ${shown ? 'text-ui-text' : 'text-ui-text-3'}`}
    >
      <span className="flex w-6 shrink-0 justify-center text-ui-text-2">{sample}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="w-4 shrink-0 text-ui-text-2">{shown && <IconCheck size={16} />}</span>
    </button>
  )
}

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
  const group = (id, field, title, values, sample, label) => (
    <div role="group" aria-labelledby={id}>
      <p id={id} className="px-2 pb-1 pt-1.5 text-xs font-medium text-ui-text-2">
        {title}
      </p>
      {values.map((value) => (
        <Row
          key={value}
          shown={!filter[field].has(value)}
          sample={sample(value)}
          label={label(value)}
          onClick={() => toggle(field, value)}
          testId={`dm-filter-${field === 'kinds' ? 'kind' : 'status'}-${value}`}
        />
      ))}
    </div>
  )
  return (
    <MapPopover
      anchor={anchor}
      containerRef={containerRef}
      width={248}
      estHeight={620}
      label={t('dmap.filter.title')}
      onClose={onClose}
      testId="dm-filter"
      className="p-1.5"
    >
      {group(
        'dm-filter-kinds',
        'kinds',
        t('dmap.filter.kinds'),
        KINDS,
        (kind) => (
          <svg
            width="24"
            height="6"
            aria-hidden="true"
            focusable="false"
            className={`dm-edge-kind-${kind}`}
          >
            <path
              d="M1 3 H23"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={DASH[kind]}
            />
          </svg>
        ),
        (kind) => t(`dmap.kind.${kind}`),
      )}
      <div className="mt-1 border-t border-ui-line pt-1">
        {group(
          'dm-filter-status',
          'statuses',
          t('dmap.filter.statuses'),
          statuses,
          (status) => {
            const Icon = STAGE_ICONS[status] || IconComment
            return <Icon size={16} />
          },
          (status) => t(`${status === 'in_review' ? 'spec.status' : 'docStage'}.${status}`),
        )}
      </div>
      {filterActive(filter) ? (
        <button
          type="button"
          onClick={() => onChange({ kinds: new Set(), statuses: new Set() })}
          data-testid="dm-filter-reset"
          title={t('dmap.filter.hint')}
          className={`${ROW} mt-1 text-ui-accent-soft-fg hover:bg-ui-surface-3`}
        >
          <span className="flex w-6 shrink-0 justify-center">
            <IconReset size={16} />
          </span>
          {t('dmap.filter.reset')}
        </button>
      ) : (
        <p className="px-2 pb-1 pt-1.5 text-xs leading-snug text-ui-text-2">
          {t('dmap.filter.hint')}
        </p>
      )}
    </MapPopover>
  )
}
