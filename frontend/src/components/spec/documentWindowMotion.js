import { motionDuration, sure } from '../../utils/motionTempo.js'
import { animate } from 'motion/mini'
import { visibleRect } from '../../utils/navigationMotion.js'
import { themeTraits } from '../../utils/themeTraits.js'

// Scope lookup to this map, including overflow entries. IDs are opaque, never selectors.
export function measureAnchor(map, id, dock) {
  const selector = dock ? '[data-dock-doc]' : '.dm-card[data-motion-doc]'
  const key = dock ? 'dockDoc' : 'motionDoc'
  let node
  for (const candidate of map.querySelectorAll(selector)) {
    if (candidate.dataset[key] !== id) continue
    node = candidate
    break
  }
  const rect = visibleRect(node)
  if (!rect) return null
  const canvas = node.closest('.dm-canvas')?.getBoundingClientRect()
  if (
    canvas &&
    (rect.right <= canvas.left ||
      rect.left >= canvas.right ||
      rect.bottom <= canvas.top ||
      rect.top >= canvas.bottom)
  ) {
    return null
  }
  // A sustained hover or keyboard focus already shows the real editor.
  // Follow only the tooltip associated with this exact restore button.
  const previewId = dock && node.querySelector('button')?.getAttribute('aria-describedby')
  const preview = previewId && node.ownerDocument.getElementById(previewId)
  const viewport = preview && preview.querySelector('.gx-peek-viewport')
  const previewRect = viewport && visibleRect(viewport)
  const width = node.offsetWidth
  const zoom = width ? rect.width / width : 1
  const style = getComputedStyle(node)
  return {
    node,
    rect: previewRect || rect,
    preview: Boolean(previewRect),
    radius: previewRect
      ? parseFloat(getComputedStyle(viewport).borderTopLeftRadius) || 0
      : parseFloat(style.borderTopLeftRadius) * zoom || 0,
    opacity: style.opacity || '1',
    title: dock ? null : visibleRect(node.querySelector('[data-motion-title]')),
  }
}

const transform = (x, y, sx, sy) => `translate3d(${x}px,${y}px,0) scale(${sx},${sy})`
const rounded = (radius, sx, sy) => `${radius / sx}px / ${radius / sy}px`

// Sample the path once. Motion interpolates these transforms on the actual window,
// without resizing the editor or driving React (or layout reads) on every frame.
const cardHandoff = 0.055
const dockHandoff = 0.14
const cardTurn = 0.38
const dockTurn = 0.32
const stops = [0, 0.025, cardHandoff, 0.09, dockHandoff, 0.2, 0.26, dockTurn, cardTurn, 0.5, 0.8, 1]

function smoothStep(progress) {
  const p = Math.min(1, progress)
  return p * p * (3 - 2 * p)
}

function surfacePath(area, { rect, radius, preview }, dock) {
  const sx = rect.width / area.width
  const sy = rect.height / area.height
  const x = rect.left - area.left
  const y = rect.top - area.top
  const uniform = Math.min(1, Math.max(sx, sy))
  const lift = dock && !preview ? Math.max(0, y) * 0.24 : 0
  return stops.map((offset) => {
    const remaining = 1 - offset
    // Unfold the short row into a proportional page with a continuous tangent.
    // A live preview already has the document's proportions and stays visible.
    const unfold = preview ? 0 : smoothStep(offset / (dock ? dockTurn : cardTurn)) * remaining
    const dx = (uniform - sx) * unfold
    const dy = (uniform - sy) * unfold
    const scaleX = sx * remaining + offset + dx
    const scaleY = sy * remaining + offset + dy
    // Grow around the card centre, or lift from the measured bottom-left
    // corner of the exact dock row (also works for the overflow list).
    const left = x * remaining - (dock ? 0 : (area.width * dx) / 2)
    const top = y * remaining - area.height * dy * (dock ? 1 : 0.5) - lift * offset * remaining
    return {
      offset,
      scaleX,
      scaleY,
      transform: transform(left, dock && y >= 0 ? Math.max(0, top) : top, scaleX, scaleY),
      borderRadius: rounded(radius * remaining + 18 * offset * remaining, scaleX, scaleY),
    }
  })
}

// Read the whole header and body before creating even the first animation.
// A running transform can otherwise force layout on the very next style read.
function cardContent(header, area, anchor, path, tracks) {
  if (!header) return
  const title = header.querySelector('[data-motion-title], h1')
  const end = visibleRect(title)
  const { rect, title: start } = anchor
  let bodyShift = 0
  if (start && end) {
    // Convert the map title into the editor's unscaled coordinates. Invert
    // both scale axes so even a zoomed card starts with undistorted type.
    const sy = rect.height / area.height
    const scale = start.height / end.height
    bodyShift = Math.max(0, (start.bottom - rect.top) / sy - (end.bottom - area.top))
    // Settle into the title's real layout box before the other tools appear.
    // Otherwise a long title can extend over the window buttons.
    const frames = path.map(({ offset, scaleX, scaleY }) => {
      const remaining = 1 - smoothStep(offset / cardTurn)
      const x = (start.left - rect.left) / scaleX - (end.left - area.left)
      const y = (start.top - rect.top) / scaleY - (end.top - area.top)
      const size = scaleX + (scale - scaleX) * remaining
      return {
        offset,
        transform: transform(x * remaining, y * remaining, size / scaleX, size / scaleY),
      }
    })
    tracks.push([title, frames])
    const bar = getComputedStyle(header)
    tracks.push([
      header,
      [
        { backgroundColor: 'transparent', borderColor: 'transparent', offset: 0 },
        { backgroundColor: 'transparent', borderColor: 'transparent', offset: 0.2 },
        { backgroundColor: bar.backgroundColor, borderColor: bar.borderTopColor, offset: 0.5 },
      ],
    ])
  }
  // Fade to each element's authored opacity. Keep the full code, owner and
  // tools clear of the travelling title even on a multi-line toolbar.
  const reveal = (from, to, shift = 0) => {
    const byOpacity = new Map()
    return (node) => {
      if (node.matches('script, style, link, template')) return
      const opacity = getComputedStyle(node).opacity || '1'
      let frames = byOpacity.get(opacity)
      if (!frames) {
        frames = [{ offset: 0, opacity: from ? 0 : Number(opacity) * 0.28 }]
        if (from) frames.push({ offset: from, opacity: 0 })
        if (shift) {
          frames[0].translate = '0 ' + shift + 'px'
          frames.push({ offset: cardTurn, translate: '0 0' })
        }
        frames.push({ offset: to, opacity })
        byOpacity.set(opacity, frames)
      }
      tracks.push([node, frames])
    }
  }
  // Keep real document content visible as soon as the map card hands off.
  const body = reveal(0, 0.54, bodyShift)
  for (const node of header.parentElement.children) {
    if (node !== header) body(node)
  }
  // Only animate siblings along the title path. No nested fades or
  // assumptions about which toolbar row the window buttons occupy.
  const tools = reveal(cardTurn, 0.8)
  for (let child = title; child && child !== header; child = child.parentElement) {
    for (const node of child.parentElement.children) {
      if (node !== child) tools(node)
    }
  }
}

export function animateDocumentWindow(host, header, area, anchor, dock, leaving, finish) {
  const path = surfacePath(area, anchor, dock)
  const tracks = []
  if (!dock) cardContent(header, area, anchor, path, tracks)
  const handoff = dock ? dockHandoff : cardHandoff
  if (anchor.node.isConnected) {
    tracks.push([
      anchor.node,
      [{ opacity: anchor.opacity }, { opacity: 0, offset: handoff }, { opacity: 0 }],
    ])
  }
  // Cam pencerenin kendi zemini yoktur: altındaki harita büyürken söner, küçülürken belirir.
  const map = themeTraits().glass && anchor.node.closest('.gx-window-map')
  if (map) tracks.push([map, [{ opacity: 1 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }]])
  const paint = path.map(({ offset, borderRadius }) => ({
    offset,
    borderRadius,
    opacity: anchor.preview ? 1 : Math.min(1, offset / handoff),
  }))

  // Motion mini plays forwards. Mirror both time and easing on the way back
  // so the title, clipping and handoff follow exactly the same trajectory.
  const duration = motionDuration(anchor.preview ? 420 : dock ? 540 : 580)
  const ease = leaving ? [0.4, 0, 0.28, 1] : [0.24, 0, 0.22, 1]
  const paintEase = leaving ? [1 - ease[2], 0, 1 - ease[0], 1] : ease
  const timing = {
    duration,
    direction: leaving ? 'reverse' : 'normal',
    easing: `cubic-bezier(${paintEase.join(',')})`,
    fill: 'both',
  }
  const frames = leaving ? path.reverse() : path
  const originalTransform = host.style.transform
  const players = []
  let movement, timeout
  let complete = finish
  let disposed = false
  const land = () => {
    if (!complete) return
    const notify = complete
    complete = null
    clearTimeout(timeout)
    notify()
  }
  const cancel = () => {
    if (disposed) return
    disposed = true
    complete = null
    clearTimeout(timeout)
    movement?.cancel()
    for (const player of players) {
      player.oncancel = null
      player.cancel()
    }
    players.length = 0
    // Mini commits its last transform inline. Release it only when the route
    // removes the flight styles, including on interruption or a failed start.
    host.style.transform = originalTransform
    if (!leaving) {
      host.style.removeProperty('--doc-canvas-x')
      host.style.removeProperty('--doc-canvas-y')
    }
  }
  try {
    if (!leaving) {
      host.style.setProperty('--doc-canvas-x', -area.left + 'px')
      host.style.setProperty('--doc-canvas-y', -area.top + 'px')
    }
    movement = animate(
      host,
      { transform: frames.map((frame) => frame.transform) },
      {
        duration: duration / 1000,
        times: frames.map(({ offset }) => (leaving ? 1 - offset : offset)),
        ease,
      },
    )
    // Paint only while travelling. Native fill avoids committing temporary
    // opacity, colour or translations over the editor's own inline styles.
    for (const [node, keyframes] of tracks) players.push(node.animate(keyframes, timing))
    const surface = host.animate(paint, timing)
    players.push(surface)
    surface.oncancel = land
    movement.finished.then(land, land)
    // External cancellation can leave a native finished promise pending.
    timeout = setTimeout(land, sure(duration) + 250)
    return cancel
  } catch (error) {
    cancel()
    throw error
  }
}
