// ============================================================================
//  Icons.jsx  —  Hafif, bagimsiz SVG ikon seti (harici paket gerektirmez).
//  Tum ikonlar `currentColor` kullanir; Tailwind text-* siniflariyla renklenir.
// ============================================================================
import { useThemeTraits } from '../../utils/themeTraits.js'
import { IconLinkBreak } from './glyphs.jsx'
import { themed } from './themedIcon.js'
import { modernGlyphs } from './modernGlyphs.jsx'

const base = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

// `move`: fareyle üstüne gelince hangi çizginin nasıl oynadığı (utils/iconMotion.js).
function Svg({ children, size = 18, className = '', move, action, motion }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      {...base}
      data-oa6={motion}
      data-move={move}
      data-icon-action={action}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

const PlainDashboard = (p) => (
  <Svg {...p} move="pop pop:1 pop:2 pop:3">
    <rect x="3" y="3" width="7" height="9" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="12" width="7" height="9" rx="1.5" />
    <rect x="3" y="16" width="7" height="5" rx="1.5" />
  </Svg>
)
export const IconDashboard = themed(PlainDashboard, modernGlyphs['overview'])

export const IconList = (p) => (
  <Svg {...p} move="draw draw:1 draw:2 pop pop:1 pop:2">
    <line x1="8" y1="6" x2="21" y2="6" />
    <line x1="8" y1="12" x2="21" y2="12" />
    <line x1="8" y1="18" x2="21" y2="18" />
    <circle cx="3.5" cy="6" r="1.2" />
    <circle cx="3.5" cy="12" r="1.2" />
    <circle cx="3.5" cy="18" r="1.2" />
  </Svg>
)

export const IconMindMap = (p) => (
  <Svg {...p} move="pop pop:3 pop:4 pop:5 draw:1 draw:2 draw:2 draw:2">
    <rect x="1.5" y="9.5" width="6.5" height="5" rx="1.6" />
    <rect x="16" y="2.6" width="6.5" height="4.6" rx="1.6" />
    <rect x="16" y="9.7" width="6.5" height="4.6" rx="1.6" />
    <rect x="16" y="16.8" width="6.5" height="4.6" rx="1.6" />
    <path d="M8 12h3.5" />
    <path d="M11.5 12V4.9h4.5" />
    <path d="M11.5 12h4.5" />
    <path d="M11.5 12v7.1h4.5" />
  </Svg>
)

// Issue #129: "Bileşenler" menusu — urun kirilimindeki bir bileseni (kutu)
// temsil eden izometrik kup.
export const IconComponent = (p) => (
  <Svg {...p} move="- draw draw:2">
    <path d="M12 2.5 21 7v10l-9 4.5L3 17V7l9-4.5Z" />
    <path d="M3 7l9 4.5L21 7" />
    <path d="M12 11.5V21.5" />
  </Svg>
)

export const IconMatrix = (p) => (
  <Svg {...p} move="- draw draw:1 draw:2 draw:3">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <line x1="3" y1="9" x2="21" y2="9" />
    <line x1="3" y1="15" x2="21" y2="15" />
    <line x1="9" y1="3" x2="9" y2="21" />
    <line x1="15" y1="3" x2="15" y2="21" />
  </Svg>
)

export const IconShield = (p) => (
  <Svg {...p} move="beat draw:2">
    <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
    <path d="M9.5 12l1.8 1.8L15 10" />
  </Svg>
)

const PlainHistory = (p) => (
  <Svg motion="history" {...p} move="rewind rewind spin">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <polyline points="3 3 3 8 8 8" />
    <polyline points="12 7 12 12 15 14" />
  </Svg>
)
export const IconHistory = themed(PlainHistory, modernGlyphs['write-log'])

export const IconPlus = (p) => (
  <Svg motion="add" action="plus" {...p} move="turn turn">
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </Svg>
)

export const IconMinus = (p) => (
  <Svg {...p} move="draw">
    <line x1="5" y1="12" x2="19" y2="12" />
  </Svg>
)

export const IconFit = (p) => (
  <Svg {...p} move="beat">
    <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
  </Svg>
)

export const IconEdit = (p) => (
  <Svg motion="edit" {...p} move="draw write">
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
  </Svg>
)

export const IconTrash = (p) => (
  <Svg action="trash" {...p} move="lid - - lid">
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </Svg>
)

export const IconCloudLink = (p) => (
  <Svg {...p} move="- draw:1">
    <path d="M8 18H6a4.5 4.5 0 0 1-.4-9 7 7 0 0 1 13.5.4 4.3 4.3 0 0 1 1.2 8" />
    <path d="m10 21 7-7m-5.5 0H17v5.5" />
  </Svg>
)
export const IconLink = (p) => (
  <Svg action="link" {...p} move="join-r join-l">
    <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5" />
    <path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5" />
  </Svg>
)

const PlainUnlink = (p) => (
  <Svg {...p}>
    <path d="M16 7l3-3a4.2 4.2 0 0 1 6 6" transform="scale(0.8) translate(2 2)" />
    <path d="M9 17l-3 3a4.2 4.2 0 0 1-6-6" transform="scale(0.8) translate(2 2)" />
    <line x1="4" y1="4" x2="20" y2="20" />
  </Svg>
)

export const IconUnlink = (p) =>
  useThemeTraits().glyphs ? <IconLinkBreak {...p} /> : <PlainUnlink {...p} />

export const IconSearch = (p) => (
  <Svg motion="search" action="search" {...p} move="seek seek">
    <circle cx="11" cy="11" r="7" />
    <line x1="21" y1="21" x2="16.5" y2="16.5" />
  </Svg>
)

export const IconBug = (p) => (
  <Svg {...p} move="nod nod">
    <rect x="7.5" y="8" width="9" height="12" rx="4.5" />
    <path d="M9 8a3 3 0 0 1 6 0M12 12v8M7.5 14H3.5M20.5 14h-4M7.8 10.5 4.5 8M16.2 10.5 19.5 8M8 17.5 5 20M16 17.5l3 2.5" />
  </Svg>
)

export const IconQuestion = (p) => (
  <Svg motion="help" {...p} move="beat draw:1">
    <circle cx="12" cy="12" r="9" />
    <path data-oa6-part="question" d="M9.3 9.3a2.8 2.8 0 1 1 4.2 2.5c-1 .6-1.5 1.1-1.5 2.2" />
    <path data-oa6-part="dot" d="M12 17v.01" />
  </Svg>
)

export const IconFlag = (p) => (
  <Svg {...p} move="wave">
    <path d="M5 21V4m0 1c4-2.5 8 2.5 14 0v9c-6 2.5-10-2.5-14 0" />
  </Svg>
)

export const IconFilter = (p) => (
  <Svg {...p} move="sift">
    <path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z" />
  </Svg>
)

export const IconClose = (p) => (
  <Svg motion="close" action="close" {...p} move="turn turn">
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </Svg>
)

export const IconSun = (p) => (
  <Svg motion="sun" action="sun" {...p} move="beat orbit">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
  </Svg>
)

export const IconMoon = (p) => (
  <Svg motion="moon" action="moon" {...p} move="nod">
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </Svg>
)

export const IconCheck = (p) => (
  <Svg motion="check" {...p} move="draw">
    <polyline points="20 6 9 17 4 12" />
  </Svg>
)

export const IconAlert = (p) => (
  <Svg {...p} move="beat draw:1 pop:3">
    <path d="M12 3l9 16H3l9-16z" />
    <line x1="12" y1="9" x2="12" y2="14" />
    <circle cx="12" cy="17" r="0.6" fill="currentColor" stroke="none" />
  </Svg>
)

export const IconReset = (p) => (
  <Svg {...p} move="rewind rewind">
    <polyline points="1 4 1 10 7 10" />
    <path d="M3.5 15a9 9 0 1 0 .8-9.3L1 10" />
  </Svg>
)

export const IconChevron = (p) => (
  <Svg motion="forward" {...p} move="right">
    <polyline points="9 6 15 12 9 18" />
  </Svg>
)

export const IconTarget = (p) => (
  <Svg {...p} move="pop:4 pop:2 pop">
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
)

export const IconDoc = (p) => (
  <Svg {...p} move="- - draw draw:2">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" />
    <polyline points="14 3 14 8 19 8" />
    <line x1="9" y1="13" x2="15" y2="13" />
    <line x1="9" y1="17" x2="13" y2="17" />
  </Svg>
)

export const IconUpload = (p) => (
  <Svg action="upload" {...p} move="- up up">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </Svg>
)

export const IconSparkle = (p) => (
  <Svg {...p} move="twinkle">
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
  </Svg>
)

export const IconEye = (p) => (
  <Svg {...p} move="blink blink">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
)

export const IconCheckCircle = (p) => (
  <Svg motion="check" {...p} move="beat draw:1">
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 12.5l2.2 2.2 4.8-5" />
  </Svg>
)

export const IconXCircle = (p) => (
  <Svg {...p} move="beat turn">
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5l5 5M14.5 9.5l-5 5" />
  </Svg>
)

export const IconLock = (p) => (
  <Svg {...p} move="- shut">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
)

export const IconUnlock = (p) => (
  <Svg {...p} move="- lift">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 7.7-1.5" />
  </Svg>
)

const PlainUsers = (p) => (
  <Svg {...p} move="up - join-r join-r">
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
    <path d="M16 5.2a3.2 3.2 0 0 1 0 5.6" />
    <path d="M17 13.5a5.5 5.5 0 0 1 3.5 5.5" />
  </Svg>
)
export const IconUsers = themed(PlainUsers, modernGlyphs['people'])

export const IconKey = (p) => (
  <Svg {...p} move="wrench wrench">
    <circle cx="8" cy="15" r="4" />
    <path d="M10.85 12.15L20 3m-3 0l2.5 2.5M14 6l2.5 2.5" />
  </Svg>
)

export const IconDownload = (p) => (
  <Svg action="download" {...p} move="- down down">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </Svg>
)

export const IconRefresh = (p) => (
  <Svg motion="sync" action="refresh" {...p} move="spin spin spin spin">
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M3 21v-5h5" />
  </Svg>
)

export const IconLoader = (p) => (
  <Svg {...p}>
    <line x1="12" y1="2" x2="12" y2="6" />
    <line x1="12" y1="18" x2="12" y2="22" />
    <line x1="4.93" y1="4.93" x2="7.76" y2="7.76" />
    <line x1="16.24" y1="16.24" x2="19.07" y2="19.07" />
    <line x1="2" y1="12" x2="6" y2="12" />
    <line x1="18" y1="12" x2="22" y2="12" />
    <line x1="4.93" y1="19.07" x2="7.76" y2="16.24" />
    <line x1="16.24" y1="7.76" x2="19.07" y2="4.93" />
  </Svg>
)

// Yorum balonu — ana varliklarin yorum sekmesi/dugmesi icin.
const PlainComment = (p) => (
  <Svg {...p} move="beat">
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
  </Svg>
)
export const IconComment = themed(PlainComment, modernGlyphs['comments'])

export const IconMove = (p) => (
  <Svg {...p} move="left up down right - -">
    <polyline points="5 9 2 12 5 15" />
    <polyline points="9 5 12 2 15 5" />
    <polyline points="15 19 12 22 9 19" />
    <polyline points="19 9 22 12 19 15" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="12" y1="2" x2="12" y2="22" />
  </Svg>
)

// --- Yeni kabuk (05 §5.6): 24x24 ızgara, 1.8 çizgi, yuvarlak uçlu ---------------
export const IconBell = (p) => (
  <Svg motion="bell" {...p} move="ring ring:1">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </Svg>
)
export const IconMenu = (p) => (
  <Svg motion="rail" {...p} move="draw draw:1 draw:2">
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="18" x2="20" y2="18" />
  </Svg>
)
export const IconMore = (p) => (
  <Svg motion="more" action="more" {...p} move="up up:1 up:2">
    <circle data-oa6-part="pulse" cx="5" cy="12" r="1" />
    <circle data-oa6-part="pulse" cx="12" cy="12" r="1" />
    <circle data-oa6-part="pulse" cx="19" cy="12" r="1" />
  </Svg>
)
export const IconSidebar = (p) => (
  <Svg motion="rail" action="sidebar" {...p} move="- right">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <line x1="9" y1="4" x2="9" y2="20" />
  </Svg>
)
export const IconPanelRight = (p) => (
  <Svg motion="rail" {...p} move="- left">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <line x1="15" y1="4" x2="15" y2="20" />
  </Svg>
)
export const IconFolderPlus = (p) => (
  <Svg {...p} move="- turn">
    <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <path d="M12 10.5v6m-3-3h6" />
  </Svg>
)
export const IconTestChecklist = (p) => (
  <Svg {...p} move="- - draw:1">
    <rect x="4" y="4" width="16" height="18" rx="2" />
    <rect x="9" y="2" width="6" height="4" rx="1" fill="currentColor" />
    <path d="m8 14 3 3 5-6" />
  </Svg>
)
export const IconFlask = (p) => (
  <Svg {...p} move="nod nod nod">
    <path d="M9 3h6" />
    <path d="M10 3v6L4.5 18.5A1.5 1.5 0 0 0 5.8 21h12.4a1.5 1.5 0 0 0 1.3-2.5L14 9V3" />
    <path d="M7.5 15h9" />
  </Svg>
)
export const IconArrowUp = (p) => (
  <Svg motion="up" action="up" {...p} move="up up">
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="5 12 12 5 19 12" />
  </Svg>
)
export const IconArrowDown = (p) => (
  <Svg motion="mode" action="down" {...p} move="down down">
    <line x1="12" y1="5" x2="12" y2="19" />
    <polyline points="19 12 12 19 5 12" />
  </Svg>
)
const PlainLayers = (p) => (
  <Svg {...p} move="up down -">
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 17 12 22 22 17" />
    <polyline points="2 12 12 17 22 12" />
  </Svg>
)
export const IconLayers = themed(PlainLayers, modernGlyphs['resources'])
export const IconReview = (p) => (
  <Svg {...p} move="draw:1 -">
    <path d="M9 11l3 3 8-8" />
    <path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
  </Svg>
)
export const IconKeyboard = (p) => (
  <Svg motion="keys" {...p} move="- draw">
    <rect x="2" y="6" width="20" height="12" rx="2" />
    <path data-oa6-part="pulse" d="M6 10h.01" />
    <path data-oa6-part="pulse" d="M10 10h.01" />
    <path data-oa6-part="pulse" d="M14 10h.01" />
    <path data-oa6-part="pulse" d="M18 10h.01" />
    <path d="M7 14h10" />
  </Svg>
)
export const IconUser = (p) => (
  <Svg motion="account" {...p} move="up:1 grow">
    <circle data-oa6-part="head" cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </Svg>
)
export const IconLogout = (p) => (
  <Svg motion="exit" {...p} move="- right right">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </Svg>
)
export const IconCopy = (p) => (
  <Svg action="copy" {...p} move="down up">
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </Svg>
)

const PlainSettings = (p) => (
  <Svg motion="gear" {...p} move="- orbit">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Svg>
)
export const IconSettings = themed(PlainSettings, modernGlyphs['settings'])

// --- İşlem simgeleri (görev tanımı 27 §7) ------------------------------------
export const IconSend = (p) => (
  <Svg action="send" {...p} move="fly fly">
    <path d="M22 2 11 13" />
    <path d="M22 2 15 22l-4-9-9-4 20-7z" />
  </Svg>
)
export const IconPlay = (p) => (
  <Svg {...p} move="right">
    <polygon points="7 4 20 12 7 20 7 4" />
  </Svg>
)
export const IconInfo = (p) => (
  <Svg {...p} move="beat draw:1 pop:3">
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="11" x2="12" y2="16" />
    <circle cx="12" cy="8" r="0.6" fill="currentColor" stroke="none" />
  </Svg>
)
export const IconHeading = (p) => (
  <Svg {...p} move="draw">
    <path d="M6 5v14M18 5v14M6 12h12" />
  </Svg>
)
export const IconText = (p) => (
  <Svg {...p} move="draw draw:1 draw:2">
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="18" x2="14" y2="18" />
  </Svg>
)
export const IconArrowLeft = (p) => (
  <Svg motion="back" action="left" {...p} move="left left">
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </Svg>
)
export const IconArrowRight = (p) => (
  <Svg motion="forward" action="right" {...p} move="right right">
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </Svg>
)
export const IconImage = (p) => (
  <Svg {...p} move="- pop:3 draw">
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="8.5" cy="9.5" r="1.5" />
    <path d="m21 15-5-5-11 10" />
  </Svg>
)
