const OA4_PATHS = {
  layers: 'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 0 1 5.8 1c0 2-2.9 2.5-2.9 4M12 17h.01',
  focus:
    'M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3M21 16v3a2 2 0 0 1-2 2h-3',
  restore: 'M3 8h5V3M16 3v5h5M3 16h5v5M16 21v-5h5',
  palette:
    'M12 22a10 10 0 1 1 10-10c0 2-1.8 3-3.7 3H16a2 2 0 0 0-1.6 3.2A2.4 2.4 0 0 1 12 22ZM7 12h.6M9 7.8h.6M14 6.8h.6M17.4 10.3h.6',
  account:
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM15.5 10a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5.7 19.4a6.5 6.5 0 0 1 12.6 0',
  back: 'M15 6l-6 6 6 6',
  forward: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  check: 'M5 12l4 4L19 6',
  settings:
    'M10 3h4l.6 2.1 2.1 1.2 2.2-.5 2 3.4-1.6 1.6v2.4l1.6 1.6-2 3.4-2.2-.5-2.1 1.2L14 21h-4l-.6-2.1-2.1-1.2-2.2.5-2-3.4 1.6-1.6v-2.4L3.1 9.2l2-3.4 2.2.5 2.1-1.2ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0Z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c-5 5-5 15 0 20 5-5 5-15 0-20Z',
  glossary: 'M3 4h4v16H3z M9 4h4v16H9z M15 5l4-1 3 15-4 1z',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M18 6 6 18',
  keys: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  system: 'M4 4h16a2 2 0 0 1 2 2v10H2V6a2 2 0 0 1 2-2ZM12 16v4M8 20h8',
}
const sharedKeys = {
  focus: 'full',
  down: 'mode',
  settings: 'gear',
  glossary: 'folder',
  layers: 'folder',
  info: 'help',
  plus: 'add',
  system: 'present',
}

// Split only absolute subpaths, once. This leaves the OA-04 coordinates,
// stroke and joins intact, with no second copy beneath the moving glyph.
const parts = {
  help: [null, 'question', 'dot'],
  palette: [null, 'pulse', 'pulse', 'pulse', 'pulse'],
  account: [null, 'head'],
  keys: [null, 'pulse', 'pulse', 'pulse', 'pulse'],
}
const drawings = Object.fromEntries(
  Object.entries(OA4_PATHS).map(([name, d]) => {
    const labels = parts[name]
    if (!labels) return [name, <path d={d} />]
    return [
      name,
      d.split(/(?=M)/).map((path, i) => <path key={path} d={path} data-oa6-part={labels[i]} />),
    ]
  }),
)

export default function ToolbarIcon({ name, size = 16 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-toolbar-icon={name}
      data-oa6={sharedKeys[name] || name}
      data-icon-action={name === 'search' || name === 'plus' ? name : undefined}
      data-move={name === 'plus' ? 'turn' : undefined}
    >
      {name === 'book' ? (
        <>
          <path d="M12 6Q8 3 3 4v14q5-1 9 2Z" />
          <path data-oa6-part="page" d="M12 6q4-3 9-2v14q-5-1-9 2Z" />
        </>
      ) : name === 'info' ? (
        <>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 11v5" />
          <path data-oa6-part="dot" d="M12 8h.01" />
        </>
      ) : (
        drawings[name]
      )}
    </svg>
  )
}
