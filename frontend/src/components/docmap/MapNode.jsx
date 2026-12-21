// ============================================================================
//  MapNode.jsx — Belge haritasında bir belge bloğu. Kısa kod + başlık, sürüm, durum rozeti,
//  tür, varsa madde sayısı ve tek durum satırı. Çift tıklama / Enter açar.
//  Düzenleyebilenler için dört bağ portu (üzerine gelince / odakta belirir; yalnız işaretçi
//  içindir, klavyede "L" tuşu aynı işi görür). Renk (madde 11): sol kenar çubuğu + kısa kod etiketi
//  tonlu zeminde (motion-docmap.css paleti). `chain`: seçili bloğun zinciri ('near' | 'far');
//  `faded`: süzgeç dışı; `flash`: haritada bul eşleşmesi kısa süre parlar.
// ============================================================================
import { memo } from 'react'
import { NODE_H, NODE_W } from './engine/index.js'
import StageBadge from '../spec/StageBadge.jsx'
import LivePeople from '../spec/LivePeople.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { documentVersion } from '../spec/docStage.js'
import { contentIcons } from '../spec/documentPurposeIcons.js'
import { IconMatrix } from '../common/Icons.jsx'
import { mapCaption } from './mapMath.js'

const PORTS = [
  ['top', { left: '50%', top: 0 }],
  ['right', { left: '100%', top: '50%' }],
  ['bottom', { left: '50%', top: '100%' }],
  ['left', { left: 0, top: '50%' }],
]
const TONE = {
  warn: 'text-ui-warn',
  info: 'text-ui-accent-soft-fg',
  ok: 'text-ui-ok',
  muted: 'text-ui-text-3',
}
const BADGE = {
  accent: 'bg-ui-accent text-ui-accent-fg',
  info: 'bg-ui-info-bg text-ui-info',
  ok: 'bg-ui-ok-bg text-ui-ok',
}

// Target highlights change across the whole map at drag start. Keep unchanged
// card contents, focus refs and badges mounted without rendering them again.
const MapCard = memo(function MapCard({
  doc,
  selected,
  targetReason,
  canEdit,
  status,
  caption,
  approvalBadge,
  ariaLabel,
  registerRef,
  onFocus,
  onOpen,
  people,
}) {
  const { t } = useLang()
  const { purpose, type, count, label } = caption ?? mapCaption(doc, t)
  const TypeIcon =
    doc.officeFormat === 'xlsx' ? IconMatrix : contentIcons[purpose] || contentIcons.text
  const version = documentVersion(doc)
  const editionHint = t('dmap.version', { label: version })
  const statusId = `dm-status-${doc.id}`
  const shortCode = doc.shortCode || doc.code || ''
  return (
    <div
      ref={(el) => registerRef?.(doc.id, el)}
      data-motion-doc={doc.id}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-describedby={statusId}
      aria-keyshortcuts={canEdit ? 'Enter L I Shift+F10' : 'Enter I Shift+F10'}
      aria-pressed={selected}
      title={targetReason || undefined}
      onFocus={() => onFocus?.(doc.id)}
      onDoubleClick={() => onOpen?.(doc)}
      className="dm-card ui-focus relative flex h-full w-full flex-col gap-1 overflow-hidden rounded-xl border border-ui-line bg-ui-surface px-3 py-2 text-left shadow-e1"
    >
      {doc.color && <span className="dm-accent" aria-hidden="true" />}
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          data-motion-code=""
          className={`min-w-0 truncate rounded px-1.5 font-mono text-xs font-bold leading-5 ${
            doc.color ? 'dm-tag' : 'bg-ui-accent-soft text-ui-accent-soft-fg'
          }`}
        >
          {shortCode}
        </span>
        {doc.code && doc.code !== shortCode && (
          <span className="min-w-0 truncate font-mono text-xs text-ui-text-3">{doc.code}</span>
        )}
        <span className="ml-auto inline-flex shrink-0 items-center gap-1">
          <StageBadge doc={doc} compact />
          <span
            className="max-w-[72px] truncate text-xs font-semibold tabular-nums text-ui-text-2"
            title={editionHint}
          >
            {version}
          </span>
        </span>
      </div>
      <div
        data-motion-title=""
        className="truncate text-sm font-semibold text-ui-text"
        title={doc.title}
      >
        {doc.title}
      </div>
      <div className="flex h-5 min-w-0 items-center gap-2">
        <span className="flex min-w-0 items-center gap-1 text-xs text-ui-text-2" title={label}>
          <span className="shrink-0 text-ui-accent-soft-fg" aria-hidden="true">
            <TypeIcon size={14} />
          </span>
          <span className="truncate font-medium">{type}</span>
          {count && <span className="shrink-0 tabular-nums">· {count}</span>}
        </span>
        {approvalBadge && !doc.baseline && (
          <span
            className={`ml-auto min-w-0 truncate rounded px-1.5 text-xs font-semibold leading-5 ${BADGE[approvalBadge.tone] || BADGE.info}`}
            data-testid={`dm-approval-${doc.code || doc.id}`}
            data-tone={approvalBadge.tone}
          >
            {approvalBadge.text}
          </span>
        )}
      </div>
      <div
        id={statusId}
        style={
          people?.length
            ? { marginRight: 8 + 24 * new Set(people.map((p) => p.mode)).size }
            : undefined
        }
        data-testid={`dm-status-${doc.code || doc.id}`}
        title={status?.text}
        className={`truncate text-xs ${TONE[status?.tone] || TONE.muted}`}
      >
        {status?.short || status?.text}
      </div>
    </div>
  )
})

function MapNode({
  doc,
  pos,
  at = pos,
  selected = false,
  dim = false,
  target = null,
  snappedPort = null,
  targetReason = '',
  dragging = false,
  chain = null,
  faded = false,
  flash = false,
  affected = false,
  waveDelay = null,
  impactStop = false,
  canEdit = false,
  status,
  caption,
  approvalBadge = null,
  ariaLabel,
  portLabel,
  registerRef,
  onFocus,
  onOpen,
  people,
  onActivity,
  onHover,
}) {
  return (
    <div
      className="dm-node"
      data-node-id={doc.id}
      data-testid={`dm-node-${doc.code || doc.id}`}
      data-x={at.x}
      data-y={at.y}
      data-selected={selected ? 'true' : undefined}
      data-dim={dim ? 'true' : undefined}
      data-target={target || undefined}
      data-dragging={dragging ? 'true' : undefined}
      data-chain={chain || undefined}
      data-faded={faded ? 'true' : undefined}
      data-flash={flash ? 'true' : undefined}
      data-impact={affected ? (impactStop ? 'stop' : 'step') : undefined}
      data-color={doc.color || undefined}
      onPointerEnter={onHover ? () => onHover(doc.id) : undefined}
      onPointerLeave={onHover ? () => onHover(null) : undefined}
      style={{
        width: NODE_W,
        height: NODE_H,
        '--dm-at': `translate(${pos.x}px, ${pos.y}px)`,
      }}
    >
      <MapCard
        doc={doc}
        selected={selected}
        targetReason={targetReason}
        canEdit={canEdit}
        status={status}
        caption={caption}
        approvalBadge={approvalBadge}
        ariaLabel={ariaLabel}
        registerRef={registerRef}
        onFocus={onFocus}
        onOpen={onOpen}
        people={people}
      />
      {waveDelay != null && (
        <span
          aria-hidden="true"
          className="dm-impact-wave"
          style={{ animationDelay: `${waveDelay}ms` }}
        />
      )}
      {people?.length > 0 && (
        <LivePeople kind="map" people={people} onJump={(entry) => onActivity?.(doc, entry)} />
      )}
      {canEdit &&
        PORTS.map(([side, style]) => (
          <span
            key={side}
            data-port={side}
            data-snapped={side === snappedPort || undefined}
            aria-hidden="true"
            title={portLabel}
            className="dm-port"
            style={style}
          />
        ))}
    </div>
  )
}

export default memo(MapNode)
