// ============================================================================
//  MapEdge.jsx — İki belge arasındaki bağ: kübik eğri + TO ucunda ok başı. Tür başına sakin
//  ayrım: karşılar düz, doğrular kesik, atıf noktalı (renk belirteçleri motion-docmap.css).
//  Kapsam `mid` noktasında küçük bir hap ("%72") ve çizgi kalınlığıyla; kapsam yoksa ilişki adı gösterilir.
//  Şüpheli madde bağı varsa uyarı noktası ve yavaş akan uyarı kesiği. Sunucu `missingRules`
//  bildirirse (iki belgenin maddeleri arasında bağ kuralı yok) hapın solunda küçük bir uyarı işareti.
//  Yol (`ep`) çağıranın önbelleğinden gelir (engine edgePath): aynı nesne = yeniden çizim yok.
//  Üstüne gelince (madde 48) kalınlaşır (`hover`; çağıran onu en sona çizer: üste çıkar); blok
//  üstüne gelince o bloğun bağları hafifçe vurgulanır (`hl`). `chain`: seçili bloğun zinciri;
//  `faded`: süzgeç dışı (soluk, kaybolmaz).
// ============================================================================
import { memo } from 'react'
import { strokeWidthFor } from './mapMath.js'
import CountUp from '../trace-visuals/CountUp.jsx'

import { DASH } from '../../utils/documentRelations.js'

const ARROW_LEN = 11
const ARROW_HALF = 6
// Ok ucu bloğun kenarına 3 birim girer (blok katmanı üstte kalır): kalın çizginin ucu görünmez.
const ARROW_INSET = 3

/** Kapsam hapının yaklaşık genişliği (SVG metin ölçümü olmadan). */
export const pillWidth = (text) => 14 + String(text).length * 7.5

function MapEdge({
  link,
  ep,
  impact,
  duration,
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
  const deg = (ep.angle * 180) / Math.PI
  const tip = {
    x: ep.to.x + Math.cos(ep.angle) * ARROW_INSET,
    y: ep.to.y + Math.sin(ep.angle) * ARROW_INSET,
  }
  const label = [...kindLabel].length > 18 ? [...kindLabel].slice(0, 17).join('') + '…' : kindLabel
  const percent = lang === 'tr' ? `%${pct}` : `${pct}%`
  const pillText = pct == null ? label : [label, percent].filter(Boolean).join(' · ')
  const pw = pillWidth(pillText)
  const suspect = Number(link.suspect) || 0
  const rules = Array.isArray(link.missingRules) && link.missingRules.length > 0
  const ruleX = ep.mid.x - (pillText ? pw / 2 + 12 : 0)
  return (
    <g
      className={`dm-edge dm-edge-kind-${link.kind}`}
      data-testid={`dm-edge-${link.id}`}
      data-kind={link.kind}
      data-source={link.fromDocumentId}
      data-target={link.toDocumentId}
      data-dim={dim ? 'true' : undefined}
      data-active={active ? 'true' : undefined}
      data-fresh={fresh ? 'true' : undefined}
      data-chain={chain || undefined}
      data-faded={faded ? 'true' : undefined}
      data-hover={hover ? 'true' : undefined}
      data-hl={hl ? 'true' : undefined}
      data-edge-id={link.id}
      onPointerEnter={onHover ? (e) => { if (e.pointerType !== 'touch') onHover(link.id) } : undefined}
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
      <desc>{ariaLabel}</desc>
      <path className="dm-edge-halo" d={ep.d} fill="none" stroke="currentColor" strokeWidth={14} />
      {impact && (
        <path
          className="dm-impact-path"
          data-stop={suspect > 0 ? 'true' : undefined}
          d={ep.d}
          pathLength={1}
          fill="none"
          strokeWidth={w + 7}
          style={{
            animationDuration: `${duration}ms`,
            animationDelay: `${(impact.depth - 1) * duration}ms`,
          }}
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
      {fresh && (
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
        transform={`translate(${tip.x} ${tip.y}) rotate(${deg})`}
        fill="currentColor"
      />
      {pillText && (
        <g
          className="dm-pill"
          data-testid={pct == null ? `dm-relation-${link.id}` : `dm-pill-${link.id}`}
          transform={`translate(${ep.mid.x} ${ep.mid.y})`}
        >
          <rect className="dm-pill-bg" x={-pw / 2} y={-11} width={pw} height={22} rx={11} />
          <text className="dm-pill-text" textAnchor="middle" y={4.5} fontSize={12}>
            {pct == null ? (
              label
            ) : (
              <>
                {label && `${label} · `}
                {lang === 'tr' && '%'}
                <CountUp value={pct} duration={320} />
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
          cx={ep.mid.x + (pillText ? pw / 2 : 0)}
          cy={ep.mid.y - (pillText ? 10 : 0)}
          r={5}
          strokeWidth={2}
        />
      )}
      {rules && (
        <g
          className="dm-rule-mark"
          data-testid={`dm-rule-${link.id}`}
          transform={`translate(${ruleX} ${ep.mid.y})`}
        >
          <path d="M 0 -8 L 8 6 L -8 6 Z" strokeWidth={1.5} strokeLinejoin="round" />
          <path d="M 0 -3 V 1.5 M 0 3.6 V 3.7" strokeWidth={1.6} strokeLinecap="round" />
        </g>
      )}
    </g>
  )
}

export default memo(MapEdge)
