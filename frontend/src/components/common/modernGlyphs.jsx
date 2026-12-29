// Pusula Modern. The same geometry is used by navigation, menus and toolbar actions.
// Only the moving parts are marked. GİTSİS's shared iconMotion handles focus and pointer events.
const shapes = {
  me: (
    <>
      <circle cx="10" cy="7.5" r="4" />
      <path d="M2.5 20a7.5 7.5 0 0 1 11.6-6.3" />
      <path className="mg-trace" pathLength="1" d="m13.5 18 2.5 2.5 5.5-6" />
    </>
  ),
  overview: (
    <>
      <rect className="mg-nav-tile" x="3" y="3" width="7" height="10" rx="1.5" />
      <rect className="mg-nav-tile mg-next" x="14" y="3" width="7" height="6" rx="1.5" />
      <rect className="mg-nav-tile mg-next" x="3" y="17" width="7" height="4" rx="1.5" />
      <rect className="mg-nav-tile mg-last" x="14" y="13" width="7" height="8" rx="1.5" />
    </>
  ),
  projects: (
    <>
      <path d="M3 18V6a2 2 0 0 1 2-2h5l2.5 3H18a2 2 0 0 1 2 2v2" />
      <path
        className="mg-nav-sheet"
        d="M6.5 14v-4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v4M10 11.5h4"
        strokeWidth="1.45"
      />
      <path className="mg-nav-flap" d="M3 18a2 2 0 0 0 2 2h13a2 2 0 0 0 2-1.6l1.6-6.9H5.1z" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.7" />
      <path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1" />
      <path
        className="mg-nav-join"
        d="M15.5 4.5a3.7 3.7 0 0 1 0 7M17.5 14a5.5 5.5 0 0 1 4 5.3V20"
      />
    </>
  ),
  org: (
    <>
      <rect x="9" y="3" width="6" height="5" rx="1.3" />
      <path className="mg-trace" pathLength="1" d="M12 8v4H6v4" />
      <path className="mg-trace" pathLength="1" d="M12 12h6v4" />
      <rect className="mg-nav-tile mg-last" x="3" y="16" width="6" height="5" rx="1.3" />
      <rect className="mg-nav-tile mg-last" x="15" y="16" width="6" height="5" rx="1.3" />
    </>
  ),
  'write-log': (
    <>
      <path d="M3 5v5h5M3.5 9a9 9 0 1 1 .6 7" />
      <path d="M12 12l3 2" />
      <path className="mg-nav-history" d="M12 12V7" />
    </>
  ),
  comments: (
    <>
      <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-6 3.5V18a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Z" />
      <path className="mg-nav-voice" d="M8 11h.05" />
      <path className="mg-nav-voice mg-next" d="M12 11h.05" />
      <path className="mg-nav-voice mg-last" d="M16 11h.05" />
    </>
  ),
  resources: (
    <>
      <path className="mg-nav-layer" d="m3 8 9-5 9 5-9 5z" />
      <path d="m3 12 9 5 9-5" />
      <path className="mg-nav-layer" d="m3 16 9 5 9-5" />
    </>
  ),
  settings: (
    <>
      <path
        className="mg-gear"
        d="M10 3h4l.7 2.4 2.1 1.2 2.4-.5 2 3.5-1.8 1.7v2.3l1.8 1.7-2 3.5-2.4-.6-2.1 1.2L14 22h-4l-.7-2.6-2.1-1.2-2.4.6-2-3.5 1.8-1.7v-2.3L2.8 9.6l2-3.5 2.4.5 2.1-1.2Z"
      />
      <circle cx="12" cy="12.5" r="3" />
    </>
  ),
  glossary: (
    <>
      <path d="M12 6Q8 3 3 4v14q5-1 9 2Z" />
      <path className="mg-nav-book" d="M12 6q4-3 9-2v14q-5-1-9 2Z" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.3 0 2-.8 2-1.9 0-1.2-.9-1.7-.9-2.8s.9-1.8 2-1.8h1.7A4.2 4.2 0 0 0 21 10.3C21 6.2 17 3 12 3z" />
      <circle cx="6.5" cy="12.5" r=".5" />
      <circle cx="8.5" cy="8.5" r=".5" />
      <circle cx="13.5" cy="6.8" r=".5" />
      <circle cx="17.5" cy="10" r=".5" />
    </>
  ),
  monitor: (
    <>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M12 17v4m-4 0h8" />
    </>
  ),
}

function glyph(name) {
  return function ModernGlyph({ size = 18, className }) {
    return (
      <svg
        data-modern-glyph={name}
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shapes[name]}
      </svg>
    )
  }
}

export const modernGlyphs = Object.fromEntries(
  Object.keys(shapes).map((name) => [name, glyph(name)]),
)
