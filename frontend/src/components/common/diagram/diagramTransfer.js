import { motionDuration, sure } from '../../../utils/motionTempo.js'
import { DIAGRAM_ATTR, HEIGHT, WIDTH, encodeDiagram } from './diagramModel.js'
import { diagramBounds } from './diagramCanvas.js'
import { prefersReducedMotion } from '../../../utils/motion.js'

// Associate only the live save call with the exact inserted element. No
// document-wide image lookup, serialized marker or change to the save result.
const saves = new WeakMap()
const flights = new WeakMap()

function visible(rect) {
  return (
    rect?.width > 0 &&
    rect.height > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.bottom > 0
  )
}

// Keep the scale of a partially visible drawing. Fitting the entire preview
// into its visible slice would shift the shapes at the start or end of a flight.
function clippedArea(rect, clip) {
  const { left, top, width, height, right, bottom } = rect
  if (width <= 0 || height <= 0) return null
  if (left >= clip.right || right <= clip.left || top >= clip.bottom || bottom <= clip.top)
    return null
  const insets = [
    (clip.top - top) / height,
    (right - clip.right) / width,
    (bottom - clip.bottom) / height,
    (clip.left - left) / width,
  ]
  if (insets.every((v) => v <= 0)) return rect
  const inset = insets.map((v) => Math.max(0, v * 100) + '%').join(' ')
  return { left, top, width, height, right, bottom, clipPath: `inset(${inset})` }
}

function imageArea(image) {
  const rect = image.getBoundingClientRect()
  if (!visible(rect)) return null
  const clip = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  for (let el = image.parentElement; el && el !== document.body; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el)
    const clipsX = overflowX && overflowX !== 'visible'
    const clipsY = overflowY && overflowY !== 'visible'
    if (!clipsX && !clipsY) continue
    const box = el.getBoundingClientRect()
    if (clipsX) {
      clip.left = Math.max(clip.left, box.left)
      clip.right = Math.min(clip.right, box.right)
    }
    if (clipsY) {
      clip.top = Math.max(clip.top, box.top)
      clip.bottom = Math.min(clip.bottom, box.bottom)
    }
    if (clip.left >= clip.right || clip.top >= clip.bottom) return null
  }
  return clippedArea(rect, clip)
}

// The stage rectangle already includes zoom and the viewport's scroll offset.
function boardArea(viewport, model) {
  const rect = viewport.getBoundingClientRect()
  if (!visible(rect)) return null
  const stage = viewport.querySelector('.diagram-stage')?.getBoundingClientRect()
  if (!stage) return rect
  try {
    const bounds = diagramBounds(model)
    const left = stage.left + (stage.width * bounds.x) / WIDTH
    const top = stage.top + (stage.height * bounds.y) / HEIGHT
    const width = (stage.width * bounds.width) / WIDTH
    const height = (stage.height * bounds.height) / HEIGHT
    return clippedArea(
      { left, top, width, height, right: left + width, bottom: top + height },
      rect,
    )
  } catch {
    return rect
  }
}

function authorizedImage(image) {
  const src = image.getAttribute('src') || ''
  return (
    image.isConnected &&
    image.complete &&
    image.naturalWidth > 0 &&
    image.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false &&
    !image.closest('[inert], [hidden], [aria-hidden="true"], fieldset:disabled') &&
    (src.startsWith('blob:') ||
      (!image.hasAttribute('data-file-id') && src.startsWith('data:image/png;base64,')))
  )
}

export function cancelTransfer(image) {
  flights.get(image)?.()
}

function fly(image, board, opening) {
  if (!visible(board) || prefersReducedMotion() || !authorizedImage(image)) return
  const host = document.fullscreenElement || document.body
  if (!host.contains(image) || !image.closest('.rte-editable')) return
  const item = imageArea(image)
  if (!item) return
  const surface = document.createElement('canvas')
  if (!surface.animate) return
  const ctx = surface.getContext('2d')
  if (!ctx?.drawImage) return
  // Paint the already resolved preview once. The fixed, clipped container
  // leaves the editor, its selection and all scrollable extents untouched.
  const resolution = Math.min(1, 1600 / image.naturalWidth, 960 / image.naturalHeight)
  surface.width = Math.max(1, Math.round(image.naturalWidth * resolution))
  surface.height = Math.max(1, Math.round(image.naturalHeight * resolution))
  const layer = document.createElement('div')
  layer.className = 'diagram-transfer'
  layer.setAttribute('aria-hidden', 'true')
  layer.append(surface)
  const frame = (rect, opacity) => {
    const scale = Math.min(rect.width / surface.width, rect.height / surface.height)
    const x = rect.left + (rect.width - surface.width * scale) / 2
    const y = rect.top + (rect.height - surface.height * scale) / 2
    const transform = `translate(${x}px, ${y}px) scale(${scale})`
    if (item.clipPath || board.clipPath)
      return { transform, opacity, clipPath: rect.clipPath || 'inset(0%)' }
    return { transform, opacity }
  }
  let animation
  let timer
  const clear = () => {
    if (flights.get(image) !== clear) return
    window.clearTimeout(timer)
    window.removeEventListener('scroll', clear, true)
    window.removeEventListener('resize', clear)
    document.removeEventListener('visibilitychange', clear)
    layer.remove()
    flights.delete(image)
    animation?.cancel()
  }
  try {
    ctx.drawImage(image, 0, 0, surface.width, surface.height)
    cancelTransfer(image)
    flights.set(image, clear)
    host.append(layer)
    const frames = opening
      ? [frame(item, 0.95), { ...frame(board, 0.65), offset: 0.88 }, frame(board, 0)]
      : [frame(board, 0.95), { ...frame(item, 0.75), offset: 0.88 }, frame(item, 0)]
    const duration = motionDuration(430)
    animation = surface.animate(frames, { duration, easing: 'cubic-bezier(.2,.7,.25,1)' })
    animation.onfinish = clear
    animation.oncancel = clear
    timer = window.setTimeout(clear, sure(duration) + 100)
    window.addEventListener('scroll', clear, true)
    window.addEventListener('resize', clear)
    document.addEventListener('visibilitychange', clear)
    return clear
  } catch {
    // Optional feedback must never change the upload or editing outcome.
    clear()
  }
}

export function expandDiagram(viewport, initial, image = document.activeElement) {
  if (!viewport || !image?.matches('img[' + DIAGRAM_ATTR + ']') || prefersReducedMotion()) return
  if (image.getAttribute(DIAGRAM_ATTR) !== encodeDiagram(initial)) return
  return fly(image, boardArea(viewport, initial), true)
}

export function insertedDiagram(model, image) {
  const save = saves.get(model)
  if (save) save.image = image
}

export function beginDiagramSave(model, viewport) {
  if (!viewport || prefersReducedMotion()) return
  const save = { board: boardArea(viewport, model) }
  if (!save.board) return
  saves.set(model, save)
  return (success) => {
    saves.delete(model)
    const { image, board } = save
    if (!success || !image?.isConnected || !visible(board) || prefersReducedMotion()) return
    cancelTransfer(image)
    const file = image.getAttribute('data-file-id')
    const source = image.getAttribute(DIAGRAM_ATTR)
    let frame
    const clear = () => {
      if (flights.get(image) !== clear) return
      image.removeEventListener('load', ready)
      document.removeEventListener('visibilitychange', clear)
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('resize', clear)
      window.clearTimeout(timer)
      if (frame != null) cancelAnimationFrame(frame)
      flights.delete(image)
    }
    function ready() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (flights.get(image) !== clear || !authorizedImage(image)) return
        clear()
        if (
          image.getAttribute('data-file-id') === file &&
          image.getAttribute(DIAGRAM_ATTR) === source
        )
          fly(image, board, false)
      })
    }
    const timer = window.setTimeout(clear, motionDuration(800))
    flights.set(image, clear)
    document.addEventListener('visibilitychange', clear)
    window.addEventListener('scroll', clear, true)
    window.addEventListener('resize', clear)
    image.addEventListener('load', ready)
    if (image.complete && image.naturalWidth) ready()
  }
}
