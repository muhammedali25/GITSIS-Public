// ============================================================================
//  MapEdge.jsx — İki belge arasındaki bağ: kübik eğri + TO ucunda ok başı. Tür başına sakin
//  ayrım: karşılar düz, doğrular kesik, atıf noktalı (renk belirteçleri motion-docmap.css).
//  Kapsam `mid` noktasında küçük bir hap ("%72") ve çizgi kalınlığıyla; kapsam yoksa ilişki adı gösterilir.
//  Şüpheli madde bağı varsa uyarı noktası ve uyarı kesiği. Sunucu `missingRules`
//  bildirirse (iki belgenin maddeleri arasında bağ kuralı yok) hapın solunda küçük bir uyarı işareti.
//  Yol (`ep`) çağıranın önbelleğinden gelir (engine edgePath): aynı nesne = yeniden çizim yok.
//  Üstüne gelince (madde 48) kalınlaşır (`hover`; çağıran onu en sona çizer: üste çıkar); blok
//  üstüne gelince o bloğun bağları hafifçe vurgulanır (`hl`). `chain`: seçili bloğun zinciri;
//  `faded`: süzgeç dışı (soluk, kaybolmaz).
// ============================================================================
import { memo } from 'react'
import { arrowTransform, strokeWidthFor } from './mapMath.js'
import CountUp from '../trace-visuals/CountUp.jsx'

import { DASH } from '../../utils/documentRelations.js'
import './edgeTrace.css'

const ARROW_LEN = 11
const ARROW_HALF = 6

/** Kapsam hapının yaklaşık genişliği (SVG metin ölçümü olmadan). */
export const pillWidth = (text) => 14 + String(text).length * 7.5

// The reverse tangent at t=.5 points in the impact direction, even on a detour.
// Place labels on the outside of a bend and leave the path free for either signal.
function labelFrame(ep, rules) {
  const { from, to, c1, c2, mid } = ep
  let dx = from.x - to.x + c1.x - c2.x
  let dy = from.y - to.y + c1.y - c2.y
  if (!dx && !dy) {
    dx = from.x - to.x
    dy = from.y - to.y
  }
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const axis = horizontal ? 'y' : 'x'
  const side = 2 * mid[axis] < from[axis] + to[axis] ? -1 : 1
  const slope = horizontal ? Math.abs(dy / (dx || 1)) : Math.abs(dx / dy)
  const extra = rules ? 20 : 0
  return {
    room: horizontal ? Math.abs(from.x - to.x) - extra - 8 : 160,
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    position(width, height) {
      const halfW = (width + extra) / 2
      const halfH = height / 2
      return {
        x: mid.x + extra / 2 + (horizontal ? 0 : side * (halfW + 20 + slope * halfH)),
        y: mid.y + (horizontal ? side * (halfH + 20 + slope * halfW) : 0),
      }
    },
  }
}

function impactBadge(room, depth, suspect, lang, dense, text, percent) {
  const step = lang === 'tr' ? `${depth}. Adım` : `Step ${depth}`
  const warning = lang === 'tr' ? 'Şüpheli' : 'Suspect'
  const title = suspect ? `${step} · ${warning}` : step
  const compact = dense || pillWidth(title) + 16 > room
  const heading = !compact ? title : 24 + step.length * 6 <= room ? step : String(depth)
  const headingWidth = compact ? 24 + heading.length * 6 : pillWidth(heading) + 16
  const showKind = !dense && 12 + text.length * 6.5 <= room
  const shortWarning = compact && suspect && !percent && room >= 58
  const detail = shortWarning ? warning : showKind ? text : percent
  return {
    title,
    heading,
    headingWidth,
    compact,
    detail,
    showKind,
    width: Math.max(headingWidth, 12 + detail.length * 6.5),
    height: detail ? 36 : 22,
  }
}

// The trail stays under text. DocumentMap paints the referenced head in its
// common overlay, so even another link's pill can't interrupt the crossing.
// Keep the outer <g id> free for frame-fold opacity, independent of the pulse.
function EdgeTrace({ pulse, d, reverse, stop, dense }) {
  const color = stop ? 'rgb(var(--ui-warn))' : 'rgb(var(--ui-accent))'
  const path = { d, pathLength: 1, fill: 'none', strokeLinecap: 'round' }
  const tip = {
    ...path,
    className: reverse ? 'dm-impact-tip' : 'dm-signal-tip',
    strokeDasharray: '0.002 2',
  }
  return (
    <g
      className={`dm-edge-trace dm-impact-energy${reverse ? '' : ' dm-signal'}`}
      data-direction={reverse ? 'to-from' : 'from-to'}
      data-delay={pulse.delay}
      data-duration={pulse.duration}
      aria-hidden="true"
      pointerEvents="none"
    >
      <path
        {...path}
        ref={pulse.trail}
        className={reverse ? 'dm-impact-travel' : 'dm-signal-travel'}
        stroke={color}
        strokeWidth={reverse ? 8 : 5}
        strokeOpacity={reverse ? 0.46 : 0.32}
        strokeDasharray="1 1"
        strokeDashoffset={0}
        style={{ opacity: 0 }}
      />
      <defs>
        <g id={pulse.id} stroke={color}>
          <g ref={pulse.head} className="dm-edge-pulse" strokeDashoffset={0} style={{ opacity: 0 }}>
            {!dense && <path {...tip} strokeWidth={reverse ? 24 : 17} strokeOpacity={0.23} />}
            <path {...tip} strokeWidth={reverse ? 12 : 9} />
            <path {...tip} strokeWidth={reverse ? 6 : 4} stroke="rgb(var(--ui-surface))" />
          </g>
        </g>
      </defs>
    </g>
  )
}

function MapEdge({
  link,
  ep,
  impact,
  beam,
  signal,
  dense = false,
  dim,
  active,
  fresh,
  lang,
  ariaLabel,
  kindLabel = '',
  onPick,
  chain = null,
  faded = false,
  hover = false,
  hl = false,
  onHover,
}) {
  const w = strokeWidthFor(link.coverage)
  const pct = link.coverage && Number.isFinite(link.coverage.percent) ? link.coverage.percent : null
  const label = [...kindLabel].length > 18 ? [...kindLabel].slice(0, 17).join('') + '…' : kindLabel
  const percent = pct == null ? '' : lang === 'tr' ? `%${pct}` : `${pct}%`
  const pillText = pct == null ? label : [label, percent].filter(Boolean).join(' · ')
  const suspect = Number(link.suspect) || 0
  const rules = Array.isArray(link.missingRules) && link.missingRules.length > 0
  const frame = chain || impact ? labelFrame(ep, rules) : null
  const badge = impact
    ? impactBadge(frame.room, impact.depth, suspect > 0, lang, dense, pillText, percent)
    : null
  const description = badge
    ? `${ariaLabel} · ${badge.title} · ${lang === 'tr' ? 'Kayıtlı okun tersine' : 'Against the stored arrow'}`
    : ariaLabel
  const pw = badge?.width ?? pillWidth(pillText)
  const ph = badge?.height ?? 22
  const { x, y } = frame ? frame.position(pw, ph) : ep.mid
  const hasPill = Boolean(badge || pillText)
  const ruleX = x - (hasPill ? pw / 2 + 12 : 0)
  return (
    <g
      className={`dm-edge ui-focus dm-edge-kind-${link.kind}`}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={description}
      aria-keyshortcuts="Shift+F10"
      data-testid={`dm-edge-${link.id}`}
      data-kind={link.kind}
      data-source={link.fromDocumentId}
      data-target={link.toDocumentId}
      data-dim={dim ? 'true' : undefined}
      data-active={active ? 'true' : undefined}
      data-fresh={fresh ? 'true' : undefined}
      data-chain={chain || undefined}
      data-impact-step={impact?.depth}
      data-faded={faded ? 'true' : undefined}
      data-hover={hover ? 'true' : undefined}
      data-hl={hl ? 'true' : undefined}
      data-edge-id={link.id}
      onPointerEnter={
        onHover
          ? (e) => {
              if (e.pointerType !== 'touch') onHover(link.id)
            }
          : undefined
      }
      onPointerLeave={onHover ? () => onHover(null) : undefined}
      onPointerDown={(e) => {
        // Sağ tık ve dokunmatik (kıstırma / uzun basma) tuvalin işleyicilerine ulaşsın.
        if (e.button === 0 && e.pointerType !== 'touch') e.stopPropagation()
      }}
      onClick={(e) => {
        e.stopPropagation()
        onPick?.(link)
      }}
    >
      <desc>{description}</desc>
      <path className="dm-edge-halo" d={ep.d} fill="none" stroke="currentColor" strokeWidth={14} />
      {impact && (
        <path
          className="dm-impact-path"
          data-stop={suspect > 0 ? 'true' : undefined}
          d={ep.d}
          pathLength={1}
          fill="none"
          strokeWidth={w + (dense ? 5 : 7)}
        />
      )}
      <path
        className="dm-edge-line"
        d={ep.d}
        fill="none"
        stroke="currentColor"
        strokeWidth={w}
        strokeDasharray={DASH[link.kind]}
        strokeLinecap="round"
      />
      {fresh && !dense && !impact && (
        <path
          className="dm-edge-draw"
          d={ep.d}
          fill="none"
          stroke="currentColor"
          strokeWidth={w + 0.5}
          pathLength={1}
        />
      )}
      {suspect > 0 && (
        <path
          className="dm-suspect-flow"
          data-testid={`dm-suspect-${link.id}`}
          d={ep.d}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
        />
      )}
      <path
        d={`M 0 0 L ${-ARROW_LEN} ${-ARROW_HALF} L ${-ARROW_LEN + 3} 0 L ${-ARROW_LEN} ${ARROW_HALF} Z`}
        className="dm-edge-arrow"
        transform={arrowTransform(ep)}
        fill="currentColor"
      />
      {beam && (
        <EdgeTrace
          pulse={beam}
          d={ep.d}
          reverse={!signal}
          stop={Boolean(impact && suspect > 0)}
          dense={dense}
        />
      )}
      <g className="dm-edge-labels">
        {hasPill && (
          <g
            className="dm-pill"
            data-testid={pct == null ? `dm-relation-${link.id}` : `dm-pill-${link.id}`}
            transform={`translate(${x} ${y})`}
          >
            <rect className="dm-pill-bg" x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={11} />
            {badge && (
              <g className="dm-impact-heading" transform={`translate(0 ${11 - ph / 2})`}>
                <path
                  d="M -5 0 H 5 M 1 -4 L 5 0 L 1 4"
                  transform={`translate(${8 - badge.headingWidth / 2} 0) rotate(${frame.angle})`}
                />
                <text
                  className="dm-pill-text"
                  textAnchor="middle"
                  x={7}
                  y={4}
                  fontSize={badge.compact ? 11 : 12}
                >
                  {badge.heading}
                </text>
              </g>
            )}
            <text
              className="dm-pill-text"
              textAnchor="middle"
              display={badge && !badge.detail ? 'none' : undefined}
              y={badge ? 11 : 4.5}
              fontSize={badge ? 11 : 12}
            >
              {pct == null ? (
                badge ? (
                  badge.detail
                ) : (
                  label
                )
              ) : (
                <>
                  {label && (!badge || badge.showKind) && `${label} · `}
                  {lang === 'tr' && '%'}
                  {dense ? pct : <CountUp value={pct} duration={320} />}
                  {lang !== 'tr' && '%'}
                </>
              )}
            </text>
          </g>
        )}
        {suspect > 0 && (
          <circle
            className="dm-warn-dot"
            data-testid={`dm-warn-${link.id}`}
            cx={x + (hasPill ? pw / 2 : 0)}
            cy={y - (hasPill ? ph / 2 - 1 : 0)}
            r={5}
            strokeWidth={2}
          />
        )}
        {rules && (
          <g
            className="dm-rule-mark"
            data-testid={`dm-rule-${link.id}`}
            transform={`translate(${ruleX} ${y})`}
          >
            <path d="M 0 -8 L 8 6 L -8 6 Z" strokeWidth={1.5} strokeLinejoin="round" />
            <path d="M 0 -3 V 1.5 M 0 3.6 V 3.7" strokeWidth={1.6} strokeLinecap="round" />
          </g>
        )}
      </g>
    </g>
  )
}

export default memo(MapEdge)
