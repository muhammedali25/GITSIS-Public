// ============================================================================
//  MapEdge.jsx — İki belge arasındaki bağ: kübik eğri + TO ucunda ok başı. Tür başına sakin
//  ayrım: karşılar düz, doğrular kesik, atıf noktalı (renk belirteçleri motion-docmap.css).
//  Kapsam küçük bir hap ("%72") ve çizgi kalınlığıyla; kapsam yoksa ilişki adı gösterilir. Hapın yerini
//  çağıran verir (`spot`: mapMath.js `placeLabels`), vermezse çizginin ortasıdır.
//  Şüpheli madde bağı varsa uyarı noktası ve uyarı kesiği. Sunucu `missingRules`
//  bildirirse (iki belgenin maddeleri arasında bağ kuralı yok) hapın solunda küçük bir uyarı işareti.
//  Yol (`ep`) çağıranın önbelleğinden gelir (engine edgePath): aynı nesne = yeniden çizim yok.
//  Üstüne gelince (madde 48) kalınlaşır (`hover`; çağıran onu en sona çizer: üste çıkar); blok
//  üstüne gelince o bloğun bağları hafifçe vurgulanır (`hl`). `chain`: seçili bloğun zinciri;
//  `faded`: süzgeç dışı (soluk, kaybolmaz).
// ============================================================================
import { memo } from 'react'
import {
  LABEL_H,
  MARK_ROOM,
  arrowTransform,
  linkLabel,
  pillWidth,
  strokeWidthFor,
} from './mapMath.js'
import CountUp from '../trace-visuals/CountUp.jsx'

import { DASH } from '../../utils/documentRelations.js'
import './edgeTrace.css'

const ARROW_LEN = 11
const ARROW_HALF = 6

// The reverse tangent at the label points in the impact direction, even on a detour.
// Place labels on the outside of a bend and leave the path free for either signal.
function labelFrame(ep, rules, spot) {
  const { from, to, c1, c2 } = ep
  const t = spot.t ?? 0.5
  const u = 1 - t
  const slope = (axis) =>
    u * u * (from[axis] - c1[axis]) +
    2 * u * t * (c1[axis] - c2[axis]) +
    t * t * (c2[axis] - to[axis])
  let dx = slope('x')
  let dy = slope('y')
  if (!dx && !dy) {
    dx = from.x - to.x
    dy = from.y - to.y
  }
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const axis = horizontal ? 'y' : 'x'
  const side = spot[axis] < u * from[axis] + t * to[axis] - 0.01 ? -1 : 1
  const tilt = horizontal ? Math.abs(dy / (dx || 1)) : Math.abs(dx / dy)
  const extra = rules ? 20 : 0
  return {
    room: horizontal ? Math.abs(from.x - to.x) - extra - 8 : 160,
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    position(width, height) {
      const halfW = (width + extra) / 2
      const halfH = height / 2
      return {
        x: spot.x + extra / 2 + (horizontal ? 0 : side * (halfW + 20 + tilt * halfH)),
        y: spot.y + (horizontal ? side * (halfH + 20 + tilt * halfW) : 0),
      }
    },
  }
}

// Etiketin yazı taşıyan yeri (dünya birimi); mapCover.js okur. İzlemede etiket iki satırdır ve
// çizginin yanına geçer; kart seçmek etiketi yerinden oynatmaz.
export function labelPlace(ep, link, traced, spot = ep.mid) {
  const [w, h] = traced ? [136, 40] : [spot.w ?? 112, LABEL_H + 2]
  const rules = Array.isArray(link.missingRules) && link.missingRules.length > 0
  const { x, y } = traced ? labelFrame(ep, rules, spot).position(w, h) : spot
  return { x: x - w / 2, y: y - h / 2, w, h }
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
  labelId,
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
  spot = ep.mid,
}) {
  const w = strokeWidthFor(link.coverage)
  const { value: pct, name, percent, text } = linkLabel(link, kindLabel, lang)
  // Dar yerde yalnız yüzde kalır; ilişki adı ipucunda ve erişilebilir addadır.
  const label = spot.short && !impact ? '' : name
  const pillText = label === name ? text : percent
  const suspect = Number(link.suspect) || 0
  const rules = Array.isArray(link.missingRules) && link.missingRules.length > 0
  const frame = impact ? labelFrame(ep, rules, spot) : null
  const badge = impact
    ? impactBadge(frame.room, impact.depth, suspect > 0, lang, dense, pillText, percent)
    : null
  const description = badge
    ? `${ariaLabel} · ${badge.title} · ${lang === 'tr' ? 'Kayıtlı okun tersine' : 'Against the stored arrow'}`
    : ariaLabel
  const hasPill = Boolean(badge || pillText)
  // Uyarı noktası etiketin içinde, yazının önündedir; izleme etiketinde ve yazısız çizgide ayrı durur.
  const marked = suspect > 0 && hasPill && !badge
  const pw = badge?.width ?? pillWidth(pillText, marked)
  const ph = badge?.height ?? LABEL_H
  const { x, y } = frame ? frame.position(pw, ph) : spot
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
          data-marked={marked || undefined}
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
          reverse={!signal && impact?.direction !== 'up'}
          stop={Boolean(impact && suspect > 0)}
          dense={dense}
        />
      )}
      {/* DocumentMap etiketi bütün çizgilerin üstünde yeniden çizer (labelId). */}
      <g id={labelId} className="dm-edge-labels">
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
                  transform={`translate(${8 - badge.headingWidth / 2} 0) rotate(${frame.angle + (impact.direction === 'up' ? 180 : 0)})`}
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
              x={marked ? MARK_ROOM / 2 : 0}
              y={badge ? 11 : 4.5}
              fontSize={badge ? 11 : 13}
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
            cx={x + (marked ? 16 - pw / 2 : hasPill ? pw / 2 : 0)}
            cy={y - (hasPill && !marked ? ph / 2 - 1 : 0)}
            r={marked ? 4 : 5}
            strokeWidth={marked ? 0 : 2}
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
