// ============================================================================
//  MapNode.jsx — Belge haritasında bir belge bloğu. Kısa kod + başlık, sürüm, durum rozeti,
//  madde sayısı ve TEK durum satırı. Odaklanabilir (role=button); çift tıklama / Enter açar.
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

function MapNode({
  doc,
  pos,
  at = pos,
  selected = false,
  dim = false,
  target = null,
  targetReason = '',
  dragging = false,
  chain = null,
  faded = false,
  flash = false,
  impactDelay = null,
  impactStop = false,
  canEdit = false,
  status,
  itemsLabel,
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
  const { t } = useLang()
  const version = documentVersion(doc)
  const editionHint = t('dmap.version', { label: version })
  const statusId = `dm-status-${doc.id}`
  const shortCode = doc.shortCode || doc.code || ''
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
      data-impact={impactDelay == null ? undefined : impactStop ? 'stop' : 'step'}
      data-color={doc.color || undefined}
      onPointerEnter={onHover ? () => onHover(doc.id) : undefined}
      onPointerLeave={onHover ? () => onHover(null) : undefined}
      style={{
        width: NODE_W,
        height: NODE_H,
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        '--impact-delay': impactDelay == null ? undefined : `${impactDelay}ms`,
      }}
    >
      <div
        ref={(el) => registerRef?.(doc.id, el)}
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
 <span className="max-w-[72px] truncate text-xs font-semibold tabular-nums text-ui-text-2" title={editionHint}>{version}</span>
 </span>
 </div>
        <div className="truncate text-sm font-semibold text-ui-text" title={doc.title}>
          {doc.title}
        </div>
        <div className="flex h-5 min-w-0 items-center gap-2">
          <span className="truncate text-xs tabular-nums text-ui-text-2">
            {itemsLabel}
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
          style={people?.length ? {marginRight: 8 + 24 * new Set(people.map(p=>p.mode)).size} : undefined}
          data-testid={`dm-status-${doc.code || doc.id}`}
          title={status?.text}
          className={`truncate text-xs ${TONE[status?.tone] || TONE.muted}`}
        >
          {status?.short || status?.text}
        </div>
      </div>
      {people?.length > 0 && <LivePeople kind="map" people={people} onJump={entry=>onActivity?.(doc,entry)} />}
      {canEdit &&
        PORTS.map(([side, style]) => (
          <span
            key={side}
            data-port={side}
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
