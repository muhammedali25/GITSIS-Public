import { readThemeColors } from './exportMap.js'

const light = ['#2563eb', '#059669', '#b45309', '#e11d48', '#7c3aed', '#475569']
const dark = ['#60a5fa', '#34d399', '#fbbf24', '#fb7185', '#a78bfa', '#94a3b8']
const swatches = ['blue', 'green', 'amber', 'rose', 'violet', 'slate']

export function mapColors(theme, root) {
  if (theme === 'current') return readThemeColors(root)
  const base = readThemeColors(null)
  const colors =
    theme === 'dark'
      ? {
          ...base,
          surface: '#172033',
          bg: '#0f172a',
          line: '#53627a',
          text: '#f8fafc',
          text2: '#e2e8f0',
          text3: '#cbd5e1',
          accent: '#93c5fd',
          accentSoft: '#1e3a8a',
          accentSoftFg: '#dbeafe',
          verifies: '#5eead4',
          warn: '#fcd34d',
        }
      : { ...base, bg: theme === 'print' ? '#fff' : base.bg }
  for (const [i, key] of swatches.entries()) {
    const col = (theme === 'dark' ? dark : light)[i]
    colors.palette[key] = { col, tint: colors.surface, ink: colors.text }
  }
  return colors
}

export function assertRasterSize(width, height, scale) {
  const w = Math.ceil(width * scale)
  const h = Math.ceil(height * scale)
  if (!(w > 0 && h > 0 && w <= 8192 && h <= 8192 && w * h <= 16000000))
    throw new Error('mapEx.raster')
}

// Keep generated markup in an image context. The print window contains only
// a static stylesheet and the map image, with no application chrome.
export async function printMap(svg, name, current) {
  const win = window.open('about:blank', '_blank')
  if (!win) throw new Error('mapEx.popup')
  win.opener = null
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    win.document.title = name
    const style = win.document.createElement('style')
    style.textContent =
      '@page { size: landscape; margin: 10mm } body { margin: 0 } img { display: block; width: 100%; height: 95vh; object-fit: contain }'
    win.document.head.appendChild(style)
    const img = win.document.createElement('img')
    img.alt = name
    img.src = url
    await img.decode()
    if (!current() || win.closed) throw new Error('mapEx.changed')
    win.document.body.appendChild(img)
    win.addEventListener('afterprint', () => win.close(), { once: true })
    win.focus()
    win.print()
  } catch (error) {
    win.close()
    throw error
  } finally {
    URL.revokeObjectURL(url)
  }
}
