import { IconSettings } from '../common/Icons.jsx'
import { themed } from '../common/themedIcon.js'
import { modernGlyphs } from '../common/modernGlyphs.jsx'
import { IconDocLock, IconDocMap, IconDocTemplate, strokes } from '../common/glyphs.jsx'

// 24 birimlik ortak ızgara. Her parça ayrı çizgidir; sol panelde kendi hareketini yapar
// (`[hareket, yol, sıra]`, styles/motion-rail.css).
const sharedKeys = {
  'folder-open': 'folder',
  history: 'history',
  bell: 'bell',
  'book-open-text': 'book',
  'chevron-right': 'forward',
}

function glyph(name, ...paths) {
  function NavigationIcon({ size = 18, className }) {
    return (
      <svg
        data-navigation-icon={name}
        data-oa6={sharedKeys[name]}
        className={className}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {name === 'book-open-text' ? (
          <>
            <path d="M12 6Q7 3 2 5v14q5-2 10 1V6M5 9h4M5 13h3" />
            <path data-oa6-part="page" d="M12 20q5-3 10-1V5q-5-2-10 1M15 9h4M15 13h3" />
          </>
        ) : (
          strokes(paths)
        )}
      </svg>
    )
  }
  return NavigationIcon
}

export const RailChevron = glyph('chevron-right', 'M9 5l7 7-7 7')

export const RAIL_ICONS = {
  doc: themed(
    glyph(
      'folder-open',
      'M2 18V6q0-2 2-2h5l3 3h7q2 0 2 2',
      ['sheet', 'M8 11V4.5h8V11'],
      ['flap', 'M2 19l3-8h17l-3 8q-.4 1-2 1H4q-2 0-2-1Z'],
    ),
    modernGlyphs['projects'],
  ),
  review: themed(
    glyph(
      'taskbox',
      ['draw', 'M8 7l3 3 5-6', 1],
      ['dip', 'M5 5 2 14v4q0 2 2 2h16q2 0 2-2v-4l-3-9M2 14h6l1.5 2.5h5L16 14h6'],
    ),
    modernGlyphs['me'],
  ),
  download: glyph('arrow-left-right', ['right', 'M3 7h17l-4-4'], ['left', 'M21 17H4l4 4', 1]),
  dashboard: themed(
    glyph(
      'layout-dashboard',
      ['pop', 'M3 3h7v10H3z'],
      ['pop', 'M14 3h7v6h-7z', 1],
      ['pop', 'M14 13h7v8h-7z', 2],
      ['pop', 'M3 17h7v4H3z', 3],
    ),
    modernGlyphs['overview'],
  ),
  layers: glyph('wrench', [
    'wrench',
    'M21 7a6 6 0 0 1-7.6 7.1l-6.6 6.5a2.4 2.4 0 0 1-3.4-3.4l6.5-6.6A6 6 0 0 1 17 3l-4 4 4 4z',
  ]),
  history: themed(
    glyph('history', ['rewind', 'M3 4v5h5M3.5 9a9 9 0 1 1 0 6'], ['rewind', 'M12 7v5l4 2', 1]),
    modernGlyphs['write-log'],
  ),
  trash: glyph(
    'trash-2',
    ['lid', 'M3 6h18M9 6V3h6v3'],
    'M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14',
    ['draw', 'M10 10v7', 1],
    ['draw', 'M14 10v7', 2],
  ),
  list: themed(glyph('book-open-text'), modernGlyphs['glossary']),
  settings: IconSettings,
  matrix: glyph('blocks', 'M3 4h7v7H3zM3 14h7v7H3zM13 14h7v7h-7z', [
    'quarter',
    'M13 6l4.5-4.5L22 6l-4.5 4.5z',
  ]),
}

export const SECTION_ICONS = {
  'spec-documents': themed(
    glyph(
      'workflow',
      ['pop', 'M2 3h8v7H2z'],
      ['draw', 'M6 10v5a3 3 0 0 0 3 3h5', 1],
      ['pop', 'M14 14h8v7h-8z', 3],
    ),
    IconDocMap,
  ),
  'product-tree': themed(
    glyph(
      'network',
      ['pop', 'M8 2h8v6H8z'],
      ['draw', 'M12 8v4H5.5v3', 1],
      ['draw', 'M12 8v4h6.5v3', 1],
      ['pop', 'M2 15h7v6H2z', 3],
      ['pop', 'M15 15h7v6h-7z', 4],
    ),
    modernGlyphs['org'],
  ),
  'interface-management': glyph(
    'cable',
    ['up', 'M3 6h6v5H3zM4 6V3m4 3V3'],
    ['down', 'M15 13h6v5h-6zm1 5v3m4-3v3'],
    ['draw', 'M6 11v5a4 4 0 0 0 4 4h1', 1],
    ['draw', 'M18 13V8a4 4 0 0 0-4-4h-1', 1],
  ),
  'document-compatibility': themed(
    glyph('file-check-2', 'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM14 2v5h5', [
      'draw',
      'M8 14l2.5 2.5L16 11',
    ]),
    IconDocTemplate,
  ),
  'link-workbench': glyph(
    'link-2',
    ['join-l', 'M9 7H7a5 5 0 0 0 0 10h2'],
    ['join-r', 'M15 7h2a5 5 0 0 1 0 10h-2'],
    ['draw', 'M8 12h8', 2],
  ),
  review: themed(
    glyph(
      'list-checks',
      ['draw', 'M2 6l2 2 4-4'],
      ['draw', 'M12 6h10', 1],
      ['draw', 'M2 16l2 2 4-4', 3],
      ['draw', 'M12 16h10', 4],
    ),
    modernGlyphs['work-packages'],
  ),
  notifications: glyph(
    'bell',
    ['ring', 'M12 3a6 6 0 0 0-6 6q0 5-3 8h18q-3-3-3-8a6 6 0 0 0-6-6ZM12 2v1'],
    ['ring', 'M10 20q2 2 4 0', 1],
  ),
  'change-requests': themed(
    glyph(
      'file-pen-line',
      'M10 21H6q-2 0-2-2V5q0-2 2-2h7l5 5v1M13 3v5h5M8 12h4m-4 4h2m3 5 1-4 6-6 3 3-6 6z',
    ),
    modernGlyphs.changes,
  ),
  outputs: glyph('file-output', 'M12 21H4V3h10l5 5v2M14 3v5h5', [
    'right',
    'M11 15h11m-4-4 4 4-4 4',
  ]),
  import: glyph('file-input', 'M12 21H4V3h10l5 5v2M14 3v5h5', ['left', 'M22 15H11m4-4-4 4 4 4']),
  snapshots: themed(
    glyph('layers', ['up', 'M2 7l10-5 10 5-10 5z'], 'M2 12l10 5 10-5', ['down', 'M2 17l10 5 10-5']),
    IconDocLock,
  ),
  'document-library': themed(
    glyph(
      'library',
      ['up', 'M3 4h4v16H3zM3 8h4'],
      ['up', 'M10 4h3v16h-3z', 1],
      ['up', 'M16 6l3-1 3 14-3 1z', 2],
    ),
    modernGlyphs['projects'],
  ),
  dashboards: glyph(
    'panels-top-left',
    'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2Z',
    ['draw', 'M2 9h20'],
    ['draw', 'M9 9v12', 2],
  ),
  metrics: themed(
    glyph(
      'chart-no-axes-combined',
      ['draw', 'M3 12l6-6 5 4 7-7', 2],
      ['grow', 'M4 17v4'],
      ['grow', 'M10 12v9', 1],
      ['grow', 'M15 15v6', 2],
      ['grow', 'M20 10v11', 3],
    ),
    modernGlyphs.time,
  ),
  'scheduled-reports': themed(
    glyph(
      'file-chart-column',
      'M5 2h9l5 5v15H5zM14 2v5h5',
      ['grow', 'M9 18v-4'],
      ['grow', 'M12 18v-8', 1],
      ['grow', 'M15 18v-6', 2],
    ),
    modernGlyphs.reports,
  ),
}
