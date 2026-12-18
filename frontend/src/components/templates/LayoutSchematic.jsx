// ============================================================================
//  LayoutSchematic.jsx — Gereksinim bloğu yerleşiminin küçük şeması (ayrıntılı / paragraf / tablo).
//  Saf CSS/SVG; anlam metinle de verilir (renk tek başına değildir).
// ============================================================================
const bar = 'fill-ui-text-3'
const faint = 'fill-ui-line'

export default function LayoutSchematic({ layout, idPlacement = 'label' }) {
  return (
    <svg
      viewBox="0 0 120 74"
      width="120"
      height="74"
      role="img"
      aria-hidden="true"
      data-testid={`schematic-${layout}`}
      className="rounded border border-ui-line bg-ui-surface"
    >
      {layout === 'detailed' && (
        <g>
          <rect x="8" y="8" width="26" height="5" rx="1" className="fill-ui-accent" />
          <rect x="8" y="17" width="70" height="4" rx="1" className={bar} />
          <rect x="8" y="26" width="104" height="3" rx="1" className={faint} />
          <rect x="8" y="32" width="96" height="3" rx="1" className={faint} />
          <rect
            x="8"
            y="40"
            width="104"
            height="26"
            rx="1"
            fill="none"
            className="stroke-ui-field"
          />
          <line x1="8" y1="48.5" x2="112" y2="48.5" className="stroke-ui-line" />
          <line x1="8" y1="57.5" x2="112" y2="57.5" className="stroke-ui-line" />
          <line x1="40" y1="40" x2="40" y2="66" className="stroke-ui-line" />
          <line x1="76" y1="40" x2="76" y2="66" className="stroke-ui-line" />
        </g>
      )}
      {layout === 'paragraph' && (
        <g>
          {idPlacement === 'label' && (
            <>
              <rect x="8" y="10" width="28" height="5" rx="1" className="fill-ui-accent" />
              <rect x="8" y="20" width="104" height="3" rx="1" className={bar} />
              <rect x="8" y="26" width="98" height="3" rx="1" className={bar} />
              <rect x="8" y="32" width="70" height="3" rx="1" className={bar} />
              <rect x="8" y="46" width="28" height="5" rx="1" className="fill-ui-accent" />
              <rect x="8" y="56" width="104" height="3" rx="1" className={bar} />
              <rect x="8" y="62" width="60" height="3" rx="1" className={bar} />
            </>
          )}
          {idPlacement === 'prefix' && (
            <>
              <rect x="8" y="12" width="24" height="4" rx="1" className="fill-ui-accent" />
              <rect x="35" y="12" width="77" height="4" rx="1" className={bar} />
              <rect x="8" y="20" width="104" height="3" rx="1" className={bar} />
              <rect x="8" y="26" width="64" height="3" rx="1" className={bar} />
              <rect x="8" y="44" width="24" height="4" rx="1" className="fill-ui-accent" />
              <rect x="35" y="44" width="77" height="4" rx="1" className={bar} />
              <rect x="8" y="52" width="80" height="3" rx="1" className={bar} />
            </>
          )}
          {idPlacement === 'suffix' && (
            <>
              <rect x="8" y="12" width="104" height="4" rx="1" className={bar} />
              <rect x="8" y="20" width="80" height="3" rx="1" className={bar} />
              <rect x="91" y="19" width="21" height="4" rx="1" className="fill-ui-accent" />
              <rect x="8" y="44" width="104" height="4" rx="1" className={bar} />
              <rect x="8" y="52" width="60" height="3" rx="1" className={bar} />
              <rect x="71" y="51" width="21" height="4" rx="1" className="fill-ui-accent" />
            </>
          )}
        </g>
      )}
      {layout === 'table' && (
        <g>
          <rect x="8" y="10" width="104" height="9" className="fill-ui-surface-3" />
          <rect x="8" y="10" width="104" height="54" fill="none" className="stroke-ui-field" />
          {[28.5, 37.5, 46.5, 55.5].map((y) => (
            <line key={y} x1="8" y1={y} x2="112" y2={y} className="stroke-ui-line" />
          ))}
          {[30, 62, 94].map((x) => (
            <line key={x} x1={x} y1="10" x2={x} y2="64" className="stroke-ui-line" />
          ))}
          <rect x="11" y="13" width="14" height="3" rx="1" className={bar} />
          <rect x="33" y="13" width="20" height="3" rx="1" className={bar} />
          <rect x="65" y="13" width="20" height="3" rx="1" className={bar} />
          <rect x="97" y="13" width="10" height="3" rx="1" className={bar} />
        </g>
      )}
    </svg>
  )
}
