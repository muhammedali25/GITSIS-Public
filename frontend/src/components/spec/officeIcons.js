// Drawn on the same 24 × 24 grid as common/Icons. Only the glyph changes.
// Keep native buttons, access keys, toggle state, swatches and menu carets.
const icons = {
  bold: 'M7 4h7a4 4 0 0 1 0 8H7zm0 8h8a4 4 0 0 1 0 8H7z',
  italic: 'M10 4h9M5 20h9M14.5 4l-5 16',
  underline: 'M6 3v7a6 6 0 0 0 12 0V3M4 21h16',
  strikeout: 'M17 6c-1-4-11-4-11 1 0 2 2 3 5 4m3 2c3 1 4 2 4 4 0 5-11 5-12 1M3 12h18',
  superscript: 'M3 9l9 11M12 9 3 20M15 5c0-4 7-3 5 1l-5 5h6',
  subscript: 'M3 4l9 11M12 4 3 15M15 15c0-4 7-3 5 1l-5 5h6',
  incfont: 'M3 19 9 5l6 14M5 14h8M15 8l3-3 3 3',
  decfont: 'M3 19 9 5l6 14M5 14h8M15 5l3 3 3-3',
  fontcolor: 'M5 17 12 3l7 14M8 12h8M4 21h16',
  'highlight highlighter-tool': 'm5 14 10-11 6 6-11 10zM7 16l-4 5h5l2-2',
  'change-case': 'M2 18 7 5l5 13M4 14h6M15 10q6-3 6 2v6m0-5h-4a2.5 2.5 0 0 0 0 5q4 0 4-3',
  'clear-style clearstyle eraser': 'm4 13 10-10 7 7-11 11H8l-6-6zM7 10l7 7M9 21h12',
  copystyle: 'M3 4h15v6H3zM18 7h3v7h-9v2M10 16h4v5h-4z',
  'align-left': 'M3 5h18M3 10h12M3 15h18M3 20h10',
  'align-right': 'M3 5h18M9 10h12M3 15h18M11 20h10',
  'align-center': 'M3 5h18M6 10h12M3 15h18M7 20h10',
  'align-just': 'M3 5h18M3 10h18M3 15h18M3 20h18',
  setmarkers: 'M8 5h13M8 12h13M8 19h13M3 5h.6M3 12h.6M3 19h.6',
  numbering: 'M10 6h11M10 12h11M10 18h11M3 4l2-1v6M3 14c1-3 6-1 4 1l-4 5h5',
  multilevels: 'M3 5h1m4 0h13M6 12h1m4 0h10M9 19h1m4 0h7',
  linespace: 'M5 3v18M2 6l3-3 3 3M2 18l3 3 3-3M11 5h10M11 12h10M11 19h10',
  incoffset: 'M3 4h18M3 20h18M11 9h10M11 15h10M3 9l3 3-3 3',
  decoffset: 'M3 4h18M3 20h18M11 9h10M11 15h10M6 9l-3 3 3 3',
  'paragraph hidenchars': 'M19 4h-9a5 5 0 0 0 0 10h2m0-10v16m4-16v16',
  'insertimage menu-image':
    'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1M3 17l5-5 4 4 4-5 5 6M14 8h.5',
  'inserttable menu-table': 'M3 4h18v16H3zM3 9h18M3 14h18M9 9v11M15 9v11',
  'insertchart menu-chart': 'M3 3v18h18M8 16v-6m5 6V4m5 12V8',
  'insertshape menu-shape': 'M3 3h11v11H3zM14 10a6 6 0 1 1-4 4',
  inserthyperlink: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 6 6l3-3M16 13l3-3a4 4 0 0 0-6-6l-3 3',
  'textart menu-textart': 'm3 19 7-15h4l7 15M7 15h10M2 20l10-2 10 2',
  'text big-text add-text': 'M4 8V4h16v4M12 4v16M8 20h8',
  'insertequation function': 'M16 4c-3-2-6 0-6 4l-1 9q0 5-5 3M6 10h9M15 14l6 6m0-6-6 6',
  symbol: 'M3 17v3h6v-2a8 8 0 1 1 6 0v2h6v-3',
  'blankpage create-new': 'M5 3h10l4 4v14H5zM14 3v5h5M9 14h6m-3-3v6',
  'columns columns-two': 'M3 4h18v16H3zM12 4v16',
  'page-portrait pageorient pagesize': 'M5 3h14v18H5zM9 7h6M9 11h6M9 15h3',
  'page-landscape': 'M2 5h20v14H2zM6 9h12M6 13h8',
  pagemargins: 'M4 3h16v18H4zM8 7h8v10H8z',
  'bookmarks favorite': 'M6 21V4q0-1 1-1h10q1 0 1 1v17l-6-4z',
  'date datetime': 'M3 5h18v16H3zM7 3v5M17 3v5M3 11h18M7 15h2M14 15h2',
  'menu-search': 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  'menu-navigation big-menu-navigation contents': 'M3 4h18v16H3zM9 4v16M13 9h5M13 13h3',
  'menu-chat menu-comments add-comment ic-chat':
    'M3 5q0-2 2-2h14q2 0 2 2v10q0 2-2 2h-9l-6 4v-4q-1 0-1-2zM8 8h8M8 12h5',
  'menu-about': 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M11 11h1v5m-1 0h2M12 7h.1',
  undo: 'M9 4 3 10l6 6M3 10h12a6 6 0 0 1 6 6v3',
  redo: 'M15 4l6 6-6 6M21 10H9a6 6 0 0 0-6 6v3',
  'save save-copy save-form': 'M4 3h13l4 4v14H3V3zM8 3v6h8V3M8 21v-7h8v7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  'print quick-print': 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  copy: 'M8 8h12v13H8zM4 16V3h11',
  paste: 'M8 5H4v16h16V5h-4M8 3h8v5H8zM8 13h8M8 17h5',
  cut: 'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 8l12 12M8 16 20 4',
  'edit pen-tool rename': 'm4 15 12-12 5 5L9 20l-6 1zM13 6l5 5',
  'ic-docspell': 'M3 15 8 3l5 12M5 11h6m1 7 3 3 6-8',
  'ic-zoomtopage': 'M6 3h12v18H6zM12 7v10m-2-8 2-2 2 2m-4 6 2 2 2-2',
  'ic-zoomtowidth': 'M3 5v14M21 5v14M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3',
  'ic-history version-history': 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
  'ic-protect lock': 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  'dark-mode': 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12z',
  'more big-more': 'M5 12h.3M12 12h.3M19 12h.3',
  'more-vertical': 'M12 5h.3M12 12h.3M12 19h.3',
}

// Use a CSS mask rather than replacing DOM nodes managed by the editor.
export const officeIconStyles =
  '@supports (mask-image: none) { @media (forced-colors: none) {' +
  Object.entries(icons)
    .map(([names, path]) => {
      const selectors = names
        .split(' ')
        .map((name) => '.btn-' + name)
        .join(',')
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="' +
        path +
        '"/></svg>'
      return `html body.gitsis-office :is(.icon,.toolbar__icon,.menu-item-icon):is(${selectors}) {
      background: currentColor;
      filter: none;
      mask: url("data:image/svg+xml,${encodeURIComponent(svg)}") center / 92% 92% no-repeat;
    }`
    })
    .join('\n') +
  '}}'
