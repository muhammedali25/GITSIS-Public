import { IconSettings } from '../common/Icons.jsx'

// Shared 24-unit grid. Independent strokes let the existing rail animations
// move the check, arrow or lid without moving the entire outline.
function glyph(name, ...paths) {
  function NavigationIcon({ size = 18, className }) {
    return (
      <svg
        data-navigation-icon={name}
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
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    )
  }
  return NavigationIcon
}

export const RailChevron = glyph('chevron-right', 'M9 5l7 7-7 7')

export const RAIL_ICONS = {
  doc: glyph(
    'folder-open',
    'M2 18V6q0-2 2-2h5l3 3h7q2 0 2 2',
    'M2 19l3-8h17l-3 8q-.4 1-2 1H4q-2 0-2-1Z',
  ),
  review: glyph(
    'taskbox',
    'M8 7l3 3 5-6',
    'M5 5 2 14v4q0 2 2 2h16q2 0 2-2v-4l-3-9M2 14h6l1.5 2.5h5L16 14h6',
  ),
  download: glyph('arrow-left-right', 'M3 7h17l-4-4', 'M21 17H4l4 4'),
  dashboard: glyph(
    'layout-dashboard',
    'M3 3h7v10H3z',
    'M14 3h7v6h-7z',
    'M3 17h7v4H3z',
    'M14 13h7v8h-7z',
  ),
  layers: glyph(
    'wrench',
    'M21 7a6 6 0 0 1-7.6 7.1l-6.6 6.5a2.4 2.4 0 0 1-3.4-3.4l6.5-6.6A6 6 0 0 1 17 3l-4 4 4 4z',
  ),
  history: glyph('history', 'M3 4v5h5M3.5 9a9 9 0 1 1 0 6M12 7v5l4 2'),
  trash: glyph(
    'trash-2',
    'M3 6h18M9 6V3h6v3',
    'M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14',
    'M10 10v7m4-7v7',
  ),
  list: glyph(
    'book-open-text',
    'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1ZM12 6v14',
    'M5 9h4m-4 4h3m7-4h4m-4 4h3',
  ),
  settings: IconSettings,
  matrix: glyph('blocks', 'M3 4h7v7H3zM3 14h7v7H3zM13 14h7v7h-7z', 'M13 6l4.5-4.5L22 6l-4.5 4.5z'),
}

export const SECTION_ICONS = {
  'spec-documents': glyph('workflow', 'M2 3h8v7H2z', 'M14 14h8v7h-8zM6 10v5a3 3 0 0 0 3 3h5'),
  'product-tree': glyph('network', 'M8 2h8v6H8zM2 15h7v6H2zM15 15h7v6h-7zM12 8v4m-6.5 3v-3h13v3'),
  'interface-management': glyph(
    'cable',
    'M3 6h6v5H3zM4 6V3m4 3V3M6 11v5a4 4 0 0 0 4 4h1M15 13h6v5h-6zm1 5v3m4-3v3m-2-8V8a4 4 0 0 0-4-4h-1',
  ),
  'document-compatibility': glyph(
    'file-check-2',
    'M6 2h8l5 5v13q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM14 2v5h5M8 14l2.5 2.5L16 11',
  ),
  'link-workbench': glyph('link-2', 'M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8'),
  review: glyph('list-checks', 'M2 6l2 2 4-4M2 16l2 2 4-4M12 6h10M12 16h10'),
  notifications: glyph(
    'bell',
    'M12 3a6 6 0 0 0-6 6q0 5-3 8h18q-3-3-3-8a6 6 0 0 0-6-6ZM10 20q2 2 4 0M12 2v1',
  ),
  'change-requests': glyph(
    'file-pen-line',
    'M10 21H6q-2 0-2-2V5q0-2 2-2h7l5 5v1M13 3v5h5M8 12h4m-4 4h2m3 5 1-4 6-6 3 3-6 6z',
  ),
  outputs: glyph('file-output', 'M12 21H4V3h10l5 5v2M14 3v5h5M11 15h11m-4-4 4 4-4 4'),
  import: glyph('file-input', 'M12 21H4V3h10l5 5v2M14 3v5h5M22 15H11m4-4-4 4 4 4'),
  snapshots: glyph('layers', 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'),
  'document-library': glyph('library', 'M3 4h4v16H3zM10 4h3v16h-3zM16 6l3-1 3 14-3 1zM3 8h4'),
  dashboards: glyph(
    'panels-top-left',
    'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM2 9h20M9 9v12',
  ),
  metrics: glyph('chart-no-axes-combined', 'M3 12l6-6 5 4 7-7M4 17v4m6-9v9m5-6v6m5-11v11'),
  'scheduled-reports': glyph(
    'file-chart-column',
    'M5 2h9l5 5v15H5zM14 2v5h5M9 18v-4m3 4v-8m3 8v-6',
  ),
}
