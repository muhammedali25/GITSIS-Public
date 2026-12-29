import { DEFAULT_MODERN_GLASS, glassBlur, supportsRefraction } from './modernGlass.js'

// The displacement is applied to the scene behind the glass, never the text.
const SVG = 'http://www.w3.org/2000/svg'

const images = new Map()

// Panel maps are stored at half resolution. Probe the wallpaper along
// the inward normal to a rounded rectangle. The direction changes from
// perpendicular on the lip to exactly 45° on each corner bisector.
const panelCorner = 56
const lip = 4 // 8 CSS pixels at half resolution.
const scalePerPercent = 6
const maxScale = 100 * scalePerPercent
const flatPixel = new Uint32Array(Uint8Array.of(128, 128, 0, 255).buffer)[0]

function fade(t) {
  const v = Math.max(0, 1 - t)
  return v * v * (3 - 2 * v)
}

function edgeMap(
  width,
  height,
  radius = Math.min(width, height) / 2,
  rim = Math.min(14, radius * 0.68),
  corner = 0,
) {
  const key = [width, height, radius, rim, corner].join(':')
  const cached = images.get(key)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return
  const image = context.createImageData(width, height)
  const light = corner ? context.createImageData(width, height) : null
  if (corner) new Uint32Array(image.data.buffer).fill(flatPixel)
  else image.data.fill(128)
  // A short surface cannot sample as deeply as a full-size card.
  const peak = Math.min(71, radius * 2.6)
  const flat = corner ? lip : Math.ceil(rim)
  const reach = Math.ceil(radius)
  for (let y = 0; y < height; y++) {
    const fromY = Math.min(y, height - 1 - y) + 0.5
    const span = fromY < flat ? width : fromY < reach ? reach : flat
    for (let x = 0; x < width; x++) {
      if (x === span && x < width - span) x = width - span
      const offset = (y * width + x) * 4
      const dx = x + 0.5 - width / 2
      const dy = y + 0.5 - height / 2
      if (light) {
        const fromX = Math.min(x, width - 1 - x) + 0.5
        const side = Math.min(fromX, fromY)
        const cornerWeight = fade(Math.max(fromX, fromY) / radius)
        const limit = Math.min(radius, lip + (radius - lip) * cornerWeight)
        if (side >= limit) continue
        const rx = Math.max(0, corner - fromX),
          ry = Math.max(0, corner - fromY)
        const depth = rx || ry ? Math.max(0, corner - Math.hypot(rx, ry)) : side
        // Smooth the normal beyond the circle/straight join so a line
        // crossing there stays continuous as the card scrolls over it.
        const ax = Math.max(0, 1 - fromX / radius) ** 3
        const ay = Math.max(0, 1 - fromY / radius) ** 3
        const length = Math.hypot(ax, ay)
        if (!length) continue
        const ux = (-Math.sign(dx) * ax) / length,
          uy = (-Math.sign(dy) * ay) / length
        // Steep roll-off at the lip, with a shallow shoulder. A constant
        // offset through a corner would erase the dark wedge behind it.
        const bend =
          (peak * (0.66 + 0.34 * cornerWeight) * fade(side / limit)) / (1 + depth / 1.6) ** 1.75
        // Keep the farthest sample inside short panels, including rounding
        // the half-size map and the 8-bit channels. Limit the length along
        // the ray so the corner bisector stays at 45° on narrow rectangles.
        const safeBend = Math.min(
          bend,
          ux ? (((2 * (width - fromX) - 2) * 255) / maxScale - 1) / Math.abs(ux) : Infinity,
          uy ? (((2 * (height - fromY) - 2) * 255) / maxScale - 1) / Math.abs(uy) : Infinity,
        )
        const stepX = Math.round(ux * safeBend),
          stepY = Math.round(uy * safeBend)
        if (stepX || stepY) {
          image.data[offset] = 128 + stepX
          image.data[offset + 1] = 128 + stepY
          image.data[offset + 2] = 255
        }
        // Restrict the specular glint to the physical outline. The shape
        // of the fold now comes from the scene, never a painted inner arc.
        const facing = Math.abs(ux + 0.82 * uy) / 1.3
        const shine =
          (0.025 + 0.15 * facing) * fade(depth / 1.7) + (0.006 + 0.022 * facing) * fade(depth / 7)
        light.data.fill(255, offset, offset + 3)
        light.data[offset + 3] = 255 * shine * fade(side / limit)
        continue
      }

      // Moving buttons use the normal to their entire perimeter.
      const nx = Math.sign(dx) * Math.max(0, Math.abs(dx) - width / 2 + radius)
      const ny = Math.sign(dy) * Math.max(0, Math.abs(dy) - height / 2 + radius)
      const distance = Math.hypot(nx, ny)
      const depth = Math.max(0, Math.min(1, (radius - distance) / rim))
      const curve =
        0.46 * (1 - depth * depth * (3 - 2 * depth)) + 0.3 * Math.max(0, 1 - depth / 0.08) ** 2
      const bend = (curve * 100) / (distance || 1)
      const lean = 6 * (1 - depth) ** 2
      image.data.fill(128 - (nx ? nx * bend : ((2 * dx) / width) * lean), offset, offset + 3)
      image.data[offset + 3] = 128 - (ny ? ny * bend : ((2 * dy) / height) * lean)
    }
  }
  context.putImageData(image, 0, 0)
  const map = { displacement: canvas.toDataURL() }
  if (light) {
    context.putImageData(light, 0, 0)
    map.reflection = canvas.toDataURL()
  }
  if (images.size >= 24) images.delete(images.keys().next().value)
  images.set(key, map)
  return map
}

function svgElement(name, attributes) {
  const node = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
  return node
}

/** Filters use an element-relative viewport, so they can stretch with the selection. */
export function createRefraction() {
  const host = svgElement('svg', {
    width: '0',
    height: '0',
    'aria-hidden': 'true',
    'data-modern-optics': '',
  })
  host.style.cssText = 'position:absolute;pointer-events:none'
  const supported = supportsRefraction()
  let serial = 0
  let settings = DEFAULT_MODERN_GLASS
  function tune(filter, previous) {
    if (
      previous?.refraction !== settings.refraction ||
      previous?.sharpness !== settings.sharpness
    ) {
      // The former maximum now sits at 50%. Beyond it only the bend grows.
      const finish = Math.min(1, settings.refraction / 50)
      filter
        .querySelector('feDisplacementMap')
        .setAttribute('scale', String(settings.refraction * scalePerPercent))
      filter
        .querySelector('[result="refracted"]')
        .setAttribute('stdDeviation', (finish * (2.65 - settings.sharpness * 0.025)).toFixed(3))
      filter
        .querySelector('feFuncA')
        .setAttribute('slope', (Math.sqrt(finish) * (0.25 + settings.sharpness * 0.015)).toFixed(3))
    }
    if (previous?.blur !== settings.blur) {
      const material = filter.dataset.material
      const radius =
        material === 'rail'
          ? glassBlur(settings.blur, 3.6, 12)
          : material === 'overlay'
            ? glassBlur(settings.blur, 12, 24)
            : glassBlur(settings.blur, 1.65, 10)
      filter.querySelector('feGaussianBlur').setAttribute('stdDeviation', String(radius))
    }
  }
  // Keep maps and filter IDs stable while dragging. The strength never
  // changes the size of the lens map or the moving button lens.
  function setSettings(next) {
    const previous = settings
    settings = next
    host.querySelectorAll('filter[data-material]').forEach((filter) => tune(filter, previous))
    if (next.refraction !== previous.refraction) {
      for (const id of ['button', 'selection']) {
        host
          .querySelector('#gx-glass-' + id + ' feDisplacementMap')
          ?.setAttribute('scale', String(next.refraction * (id === 'selection' ? 0.5 : 0.28)))
      }
    }
  }
  function panel(width, height, corner, material = 'content') {
    const limit = Math.min(width, height) / 2
    const map = edgeMap(
      Math.round(width / 2),
      Math.round(height / 2),
      Math.min(panelCorner, limit) / 2,
      0,
      Math.min(corner, limit) / 2,
    )
    if (!map?.reflection) return
    const id = 'gx-panel-' + ++serial
    const element = svgElement('filter', {
      id,
      'data-material': material,
      x: '0',
      y: '0',
      width: '1',
      height: '1',
      'color-interpolation-filters': 'sRGB',
    })
    const highlights = svgElement('feComponentTransfer', { in: 'reflection', result: 'highlights' })
    highlights.append(svgElement('feFuncA', { type: 'linear' }))
    element.append(
      // Soften the backdrop, keeping the glyphs on the surface untouched.
      svgElement('feGaussianBlur', {
        in: 'SourceGraphic',
        edgeMode: 'duplicate',
        result: 'softened',
      }),
      svgElement('feImage', { href: map.displacement, preserveAspectRatio: 'none', result: 'map' }),
      svgElement('feDisplacementMap', {
        in: 'softened',
        in2: 'map',
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: 'rays',
      }),
      // Smooth pixel steps along highly compressed curves. Only the rim
      // uses this sample. The interior retains the user's chosen blur.
      svgElement('feGaussianBlur', { in: 'rays', edgeMode: 'duplicate', result: 'refracted' }),
      // 128/255 is not exactly 0.5. At high strength that rounding would
      // shift the whole backdrop. Composite only the displaced pixels instead.
      svgElement('feColorMatrix', {
        in: 'map',
        type: 'matrix',
        values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0',
        result: 'rim',
      }),
      svgElement('feComposite', { in: 'refracted', in2: 'rim', operator: 'in', result: 'fold' }),
      svgElement('feComposite', { in: 'fold', in2: 'softened', operator: 'over', result: 'bent' }),
      svgElement('feImage', {
        href: map.reflection,
        preserveAspectRatio: 'none',
        result: 'reflection',
      }),
      highlights,
      svgElement('feComposite', { in: 'highlights', in2: 'bent', operator: 'over' }),
    )
    tune(element)
    host.append(element)
    if (!host.isConnected) document.body.append(host)
    return element
  }
  function apply(target, id) {
    if (!supported) return
    const width = Math.min(448, target.offsetWidth)
    const height = Math.min(52, target.offsetHeight)
    if (width < 16 || height < 12) return
    const url = edgeMap(width, height)
    if (!url) return
    const name = 'gx-glass-' + id
    let filter = host.querySelector('#' + name)
    if (!filter) {
      filter = svgElement('filter', {
        id: name,
        x: '0',
        y: '0',
        width: '1',
        height: '1',
        'color-interpolation-filters': 'sRGB',
      })
      filter.append(
        svgElement('feImage', { preserveAspectRatio: 'none', result: 'map' }),
        svgElement('feDisplacementMap', {
          in: 'SourceGraphic',
          in2: 'map',
          xChannelSelector: 'R',
          yChannelSelector: 'A',
          scale: String(settings.refraction * (id === 'selection' ? 0.5 : 0.28)),
        }),
      )
      host.append(filter)
      if (!host.isConnected) document.body.append(host)
    }
    filter.firstElementChild.setAttribute('href', url.displacement)
    target.style.setProperty('--gx-lens', `url(#${name})`)
  }
  return {
    apply,
    panel,
    supported,
    setSettings,
    remove: () => {
      host.remove()
      images.clear()
    },
  }
}
