// ============================================================================
//  glyphs.jsx — Modern temanın ek simgeleri. Icons.jsx ile aynı dil: 24 birimlik ızgara,
//  1.8 çizgi, yuvarlak uç, dolgusuz. Hepsi bu proje için çizildi; dış simge paketi yoktur.
//  Hangi işin hangi simgeyi taşıdığı actionIcons.js'tedir.
// ============================================================================
import { themed } from './themedIcon.js'
import { modernGlyphs } from './modernGlyphs.jsx'

/**
 * Çizgi `[hareket, yol, sıra]` olabilir: sol panel simgeyi oynatırken parça kendi hareketini yapar
 * (styles/motion-rail.css). Başka yerde sınıfın etkisi yoktur, simge aynı durur.
 */
export function strokes(paths) {
  return paths.map((entry) => {
    if (typeof entry === 'string') return <path key={entry} d={entry} />
    const [part, d, order = 0] = entry
    return <path key={d} d={d} className={'rg-' + part} style={{ '--n': order }} />
  })
}

const glyph = (...paths) => moving(undefined, ...paths)

/** `move`: her çizginin hareketi, sırayla (utils/iconMotion.js). */
function moving(move, ...paths) {
  const { action, parts, motion, detail } =
    typeof move === 'object' && move ? move : { parts: move }
  return function Glyph({ size = 18, className = '' }) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        data-oa6={motion}
        data-move={parts}
        data-icon-action={action}
      >
        {detail
          ? paths.map((d, i) => <path key={d} d={d} data-oa6-part={detail[i]} />)
          : strokes(paths)}
      </svg>
    )
  }
}

const PAGE = 'M11 21H6.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v2.5M13.5 3v5h5'
const LENS = 'M19.3 16.2a3.1 3.1 0 1 1-6.2 0 3.1 3.1 0 0 1 6.2 0zM18.5 18.5 21 21'
const ADD = 'M17.5 14v7M14 17.5h7'
const TUBE = 'M7 3h6M8 3v6l-5 9.5A1.7 1.7 0 0 0 4.5 21H11M12 3v6l1.2 2.2M5.3 15H11'
const DAYS = 'M10 20H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5M3 10h9M8 3v4M16 3v4'
const LINES = 'M4 5h16M11 10h9M11 14h9M4 19h16'
const NODE =
  'M5 3h6a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 9v6.5a2 2 0 0 0 2 2h2.5'

/** Doküman haritası: iki doküman ve aralarındaki bağlar. Sol panelde ve görünüm seçicide aynıdır. */
export const IconDocMap = glyph(
  ['pop', 'M2.5 3.5v7a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1V5L7 2.5H3.5a1 1 0 0 0-1 1Z'],
  ['pop', 'M14.5 13.5v7a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1V15L19 12.5h-3.5a1 1 0 0 0-1 1Z', 4],
  ['draw', 'M9.5 7H15a3 3 0 0 1 3 3v2.5', 1],
  ['draw', 'M6 11.5V14a3 3 0 0 0 3 3h5.5', 2],
)
/** Ürün ekle: parça ve artı. */
export const IconCubePlus = moving(
  '- turn',
  'M11 20.5 3.5 16.4V8L11 4l7.5 4v3.5M3.5 8 11 12l7.5-4M11 12v8.5',
  'M18 15v6M15 18h6',
)
export const IconNodes = moving(
  'pop draw:1',
  'M8.5 12a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0zM21 6a2.75 2.75 0 1 1-5.5 0A2.75 2.75 0 0 1 21 6zM21 18a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0z',
  'M8.2 10.7l7.6-3.5M8.2 13.3l7.6 3.5',
)
export const IconTree = moving('draw', 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4')
const PlainBook = moving(
  { motion: 'book', detail: [null, 'page'] },
  'M12 6.5C10 4.8 6.8 4.2 3 4.5v14c3.8-.3 7 .3 9 2V6.5',
  'M12 20.5c2-1.7 5.2-2.3 9-2v-14c-3.8-.3-7 .3-9 2',
)
export const IconBook = themed(PlainBook, modernGlyphs.glossary)
export const IconTextSize = moving(
  'grow grow:2',
  'M2.5 18.5 7.5 6l5 12.5M4.3 14.5h6.4',
  'M21 11.5v7M21 15a3.2 3.5 0 1 1-6.4 0 3.2 3.5 0 0 1 6.4 0z',
)
export const IconHelp = moving(
  { motion: 'help', detail: [null, 'question', 'dot'] },
  'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z',
  'M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1-1.3 1.9',
  'M12 16.8v.1',
)
export const IconColumns = moving(
  'draw',
  'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4v16M15 4v16',
)
export const IconPin = moving(
  { parts: 'dip', action: 'down' },
  'M9 3h6M10 3v6l-3.5 3.5V14h11v-1.5L14 9V3M12 14v7',
)
export const IconBulb = moving(
  'beat -',
  'M9 17.5c0-2-3-3.5-3-7.5a6 6 0 0 1 12 0c0 4-3 5.5-3 7.5z',
  'M10 21h4',
)
export const IconDiff = moving('- pop:1', PAGE, 'M14 14.5h7M17.5 11v7M14 21h7')
export const IconLinkCopy = moving(
  '- draw:1',
  'M8 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2',
  'M14.8 12h-.8a3.5 3.5 0 0 0 0 7h.8M18.2 12h.8a3.5 3.5 0 0 1 0 7h-.8M14.8 15.5h3.4',
)
export const IconDocPlus = moving('- turn', PAGE, ADD)
export const IconDocSearch = moving('- seek', PAGE, LENS)
export const IconFlaskPlus = moving('- turn', TUBE, ADD)
export const IconFlaskSearch = moving('- seek', TUBE, LENS)
export const IconCalendarPlus = moving('- turn', DAYS, ADD)
export const IconCalendarClock = moving(
  '- spin',
  DAYS,
  'M21.5 17a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM17 14.8V17l1.5 1',
)
export const IconTimeline = moving(
  'draw pop:1',
  'M6 3v3M6 10v4M6 18v3',
  'M8 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM8 16a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM12 8h9M12 16h6',
)
export const IconBolt = moving('beat', 'M13 2.5 4.5 13.5H11l-1 8L19 10h-6.5z')
export const IconForm = moving(
  'draw pop:1',
  'M3 4h6M3 13.5h6',
  'M4.5 7.5h15a1.5 1.5 0 0 1 0 3h-15a1.5 1.5 0 0 1 0-3zM4.5 17h15a1.5 1.5 0 0 1 0 3h-15a1.5 1.5 0 0 1 0-3z',
)
export const IconSliders = moving(
  'draw pop:2',
  'M3 7h8M17 7h4M3 17h4M13 17h8',
  'M17 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM13 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
)
export const IconExternal = moving(
  'beat',
  'M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4M14 4h6v6M20 4l-9 9',
)
export const IconPrinter = moving(
  '- down',
  'M7 8V4.5A1.5 1.5 0 0 1 8.5 3h7A1.5 1.5 0 0 1 17 4.5V8M7 17H6a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-1M17.7 10.6h.01',
  'M7 13h10v6.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19.5z',
)
export const IconBookmark = moving('dip', 'M7 3h10a2 2 0 0 1 2 2v16l-7-4.5L5 21V5a2 2 0 0 1 2-2z')
export const IconIndent = moving('- right', LINES, 'M4 9.5 7 12l-3 2.5')
export const IconOutdent = moving('- left', LINES, 'M7 9.5 4 12l3 2.5')
export const IconDocArrow = moving('- right', PAGE, 'M13 17.5h8M18 14.5l3 3-3 3')
export const IconDocReturn = moving('- left', PAGE, 'M21 17.5h-8M16 14.5l-3 3 3 3')
export const IconDocCheck = moving('- draw', PAGE, 'M13.5 17.5 16 20l5-5.5')
export const IconChildPlus = moving('- turn', NODE, ADD)
export const IconChildLink = moving(
  '- pop:1',
  NODE,
  'M15.5 14h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z',
)
export const IconReturn = moving('left left', 'M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11')
export const IconSignature = moving(
  'draw write',
  'M3 20.5h18',
  'M16.5 3.5a2 2 0 0 1 3 2.8L10 15.5 6 16.5l1-4z',
)
export const IconTransfer = moving('right left', 'M5 8h16M17 4l4 4-4 4', 'M19 16H3M7 12l-4 4 4 4')
export const IconDecision = moving(
  'draw draw:1',
  'M12 21v-7M12 14 5 7M12 14l7-7',
  'M5 12V7h5M14 7h5v5',
)
export const IconWrench = moving(
  'wrench',
  'M21 7a6 6 0 0 1-7.6 7.1l-6.6 6.5a2.4 2.4 0 0 1-3.4-3.4l6.5-6.6A6 6 0 0 1 17 3l-4 4 4 4z',
)
export const IconScale = moving(
  '- nod',
  'M12 3v18M8 21h8M5 6.5h14',
  'M5 6.5 2 14a3 2.5 0 0 0 6 0zM19 6.5 16 14a3 2.5 0 0 0 6 0z',
)
export const IconDoor = moving(
  '- pop',
  'M4 21h16M6 21V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21',
  'M14.5 12v.1',
)
export const IconPaperclip = moving(
  'draw',
  'M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4l7.2-7.2',
)
export const IconBinRestore = moving(
  '- up',
  'M4 7h16M9 7V4h6v3M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12',
  'M12 17.5v-6M9.5 13.5 12 11l2.5 2.5',
)

// ---- Simge denetiminin onaylanan çizimleri ----
export const IconCompare = moving(
  'join-l join-r - draw:2 draw:2',
  'M8.5 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3.5',
  'M14.2 4H19a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4.8',
  'M11.35 2.5v19',
  'M5.3 12.65h3.3',
  'M14.4 12.65h4.5M16.65 10.4v4.5',
)
export const IconDerive = moving(
  '- draw:1 right:2',
  'M3 3.5v8a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6L8.5 2.5H4a1 1 0 0 0-1 1z',
  'M7.5 16v.5a2 2 0 0 0 2 2H21',
  'M17.5 15l3.5 3.5-3.5 3.5',
)
export const IconToRequirement = moving(
  '- draw:1 pop:2 draw:5',
  'M3 4h11M3 8h7',
  'M5 12v3a2 2 0 0 0 2 2h1.5',
  'M12.5 12H20a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 20 21h-7.5a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5z',
  'M14 16.5h4.5',
)
export const IconHeading2 = moving(
  'draw pop:2',
  'M3.5 5v12M12.5 5v12M3.5 11h9',
  'M16.5 14.8a2.1 2.1 0 1 1 3.8 1.3c-.6.9-2.5 2-3.8 3.9h4.3',
)
const PlainPalette = moving(
  { motion: 'palette', detail: [null, 'pulse', 'pulse', 'pulse'] },
  'M12 3a9 9 0 1 0 0 18c1.3 0 2-.8 2-1.9 0-1.2-.9-1.7-.9-2.8s.9-1.8 2-1.8h1.7A4.2 4.2 0 0 0 21 10.3C21 6.2 17 3 12 3z',
  'M8 12.8a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0z',
  'M10 8.2a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0z',
  'M15.3 7.6a.5.5 0 1 1-1 0 .5.5 0 0 1 1 0z',
)
export const IconPalette = themed(PlainPalette, modernGlyphs.palette)
export const IconFrame = moving(
  '- - pop:1',
  'M12.5 4.5H19a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9',
  'M3 4.5h6',
  'M7.5 10h9v6.5h-9z',
)
export const IconDocTemplate = glyph(
  'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z',
  'M14 3v5h5',
  ['draw', 'M8.5 11.5h7v3h-7z', 1],
  ['draw', 'M8.5 17.8h4', 4],
)
export const IconDocComment = moving(
  '- pop:1',
  PAGE,
  'M14.3 13h5.9a1.3 1.3 0 0 1 1.3 1.3v3.4a1.3 1.3 0 0 1-1.3 1.3h-2.7L15 21.5V19h-.7a1.3 1.3 0 0 1-1.3-1.3v-3.4a1.3 1.3 0 0 1 1.3-1.3z',
)
export const IconDocInfo = moving('- draw:1', PAGE, 'M15.8 16h1.7v5M15.5 21h4M17.4 12.9v.1')
export const IconQuality = moving(
  '- - draw:1',
  'M18 9a6 6 0 1 1-12 0 6 6 0 0 1 12 0z',
  'M8.3 14 7 21.5l5-2.7 5 2.7L15.7 14',
  'M9.7 9.2l1.6 1.6 3-3.3',
)
export const IconBellRing = moving(
  { motion: 'bell', parts: 'ring ring:1 beat' },
  'M16.8 9.5a4.8 4.8 0 0 0-9.6 0c0 5-2.2 6.7-2.2 6.7h14s-2.2-1.7-2.2-6.7',
  'M10.5 19.7a1.8 1.8 0 0 0 3 0',
  'M4.3 3.8A8 8 0 0 0 2.5 8M19.7 3.8A8 8 0 0 1 21.5 8',
)
export const IconFocus = moving(
  { motion: 'full', parts: '- beat' },
  'M9.5 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
  'M2.5 8.5 6 12l-3.5 3.5M21.5 8.5 18 12l3.5 3.5',
)
export const IconDocLock = glyph(PAGE, 'M14 16.8h7V21h-7z', [
  'lift',
  'M15.6 16.8v-1.5a1.9 1.9 0 0 1 3.8 0v1.5',
])
export const IconSideBySide = moving(
  'join-l join-r',
  'M4 4h5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 9 20H4a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 4 4z',
  'M15 4h5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 20 20h-5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 15 4z',
)
export const IconGlobe = moving(
  { motion: 'globe', parts: '- - globe' },
  'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18z',
  'M3 12h18',
  'M12 3c2.6 2.6 3.8 5.7 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.7-3.8-9S9.4 5.6 12 3z',
)
export const IconLinkPlus = moving(
  '- turn',
  'M8 5H6.5a4 4 0 0 0 0 8H8M13 5h1.5a4 4 0 0 1 4 4M8 9h5',
  'M17.5 14v7M14 17.5h7',
)
export const IconLinkBreak = moving(
  'ne sw draw:1',
  'M12 6.7l2.2-2.2a3.75 3.75 0 0 1 5.3 5.3L17.3 12',
  'M12 17.3l-2.2 2.2a3.75 3.75 0 0 1-5.3-5.3L6.7 12',
  'M5 5l14 14',
)
export const IconVModel = moving(
  'pop draw:1',
  'M6 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM22 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM14 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
  'M5 6.8l6 10.5M19 6.8l-6 10.5',
)
export const IconMiniMap = moving(
  '- draw:1',
  'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  'M14.5 4v16M17.3 8h1M17.3 11h1M17.3 14h1',
)
export const IconAutosave = moving(
  { motion: 'save', parts: 'spin spin draw:2' },
  'M20.8 13a8.9 8.9 0 1 1-2.3-7.2L21 8.3',
  'M21 3.5v4.8h-4.8',
  'M8.3 12.5l2.6 2.6 5-5.4',
)
export const IconDocClock = moving(
  '- spin',
  PAGE,
  'M21.5 17a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM17 14.8V17l1.5 1',
)
export const IconCover = moving(
  '- draw:1',
  'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  'M9 8h6M10.5 11.5h3M5 16.5h14',
)
export const IconUserLock = moving(
  '- - lift',
  'M12.7 7.5a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 0 1 7.4 0z',
  'M2.5 20a6.5 6.5 0 0 1 8.5-6.2',
  'M14 16.8h7V21h-7z M15.6 16.8v-1.5a1.9 1.9 0 0 1 3.8 0v1.5',
)
export const IconDocPen = glyph(PAGE, [
  'write',
  'M13.5 21l.7-3 4.9-4.9a1.55 1.55 0 0 1 2.2 2.2l-4.9 4.9z',
])
export const IconExpand = moving(
  { parts: 'ne sw', action: 'expand', motion: 'full', detail: ['ne', 'sw'] },
  'M14 4h6v6M20 4l-6.5 6.5',
  'M10 20H4v-6M4 20l6.5-6.5',
)
export const IconArrange = moving(
  'draw pop pop:2',
  'M12 2.5V6M12 10.5v3M12 18v3.5',
  'M5.5 6h13a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  'M8.5 13.5h7a1 1 0 0 1 1 1V17a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-2.5a1 1 0 0 1 1-1z',
)
export const IconNote = moving(
  '- - draw',
  'M5 3h14a2 2 0 0 1 2 2v9.5L14.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  'M21 14.5h-4.5a2 2 0 0 0-2 2V21',
  'M7.5 8h9M7.5 12h4',
)
/** Etki analizi: bir noktadan üç hedefe giden oklar. */
export const IconImpact = moving(
  'pop right:1 ne:1 right:1',
  'M5.4 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0z',
  'M9 12h12M18.2 9.2 21 12l-2.8 2.8',
  'M8 8.6 16.3 4M12.6 3.4l3.7.6-1.2 3.6',
  'M8 15.4l8.3 4.6M12.6 20.6l3.7-.6-1.2-3.6',
)
const PlainDevices = moving(
  { motion: 'present', parts: 'left right' },
  'M10 15.5H4.5A1.5 1.5 0 0 1 3 14V5.5A1.5 1.5 0 0 1 4.5 4h13A1.5 1.5 0 0 1 19 5.5V7.5M6 19.5h4',
  'M14.5 11h5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-5a1.5 1.5 0 0 1-1.5-1.5v-7a1.5 1.5 0 0 1 1.5-1.5zM16.5 18h1',
)
export const IconDevices = themed(PlainDevices, modernGlyphs.monitor)
export const IconHash = moving('draw', 'M9.5 4 7.5 20M16.5 4l-2 16M4.5 9h16M3.5 15h16')
export const IconUndo = moving('left left', 'M9 14 4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3')
export const IconSort = moving('beat', 'M8 9.5l4-4 4 4M8 14.5l4 4 4-4')
