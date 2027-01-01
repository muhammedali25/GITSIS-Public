import { get } from '../../services/apiClient.js'
import { isValidClearanceLevel } from '../../utils/clearance.js'
import { formatDocumentDate, formatDocumentDateTime, localDay } from '../../utils/format.js'

const SVG = 'http://www.w3.org/2000/svg'
const HTML = 'http://www.w3.org/1999/xhtml'
const svgTags = new Set(
  'svg g path circle rect line polyline polygon ellipse text tspan defs linearGradient radialGradient stop clipPath mask marker symbol use title desc foreignObject'.split(
    ' ',
  ),
)
const svgAttrs =
  'viewBox preserveAspectRatio d points x y x1 y1 x2 y2 cx cy r rx ry width height dx dy transform pathLength offset gradientUnits gradientTransform markerWidth markerHeight markerUnits refX refY orient maskUnits clipPathUnits id'.split(
    ' ',
  )
const graphicStyles =
  'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset text-anchor dominant-baseline stop-color stop-opacity clip-path mask marker-start marker-mid marker-end'.split(
    ' ',
  )
const htmlTags = new Set(
  'div section article header footer main aside h1 h2 h3 h4 h5 h6 p span ul ol li dl dt dd table caption thead tbody tfoot tr th td strong em b i small time label figure figcaption br hr'.split(
    ' ',
  ),
)
const styles =
  'display position top right bottom left box-sizing width height min-width max-width min-height max-height margin padding border border-radius box-shadow background-color background-image background-size background-position background-repeat color font-family font-size font-style font-weight line-height letter-spacing text-align text-decoration white-space overflow-wrap word-break vertical-align list-style-type table-layout border-collapse border-spacing opacity overflow-x overflow-y flex-direction flex-wrap flex-grow flex-shrink flex-basis align-items align-self align-content justify-content justify-items justify-self grid-template-columns grid-template-rows grid-auto-flow grid-column grid-row gap order aspect-ratio transform transform-origin'.split(
    ' ',
  )
const skip = new Set(
  'script style template link meta noscript iframe object embed source audio video'.split(' '),
)
const rasterData = /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=\s]+$/i
const STRIP = 28
const flowProperties = new Set(['width', 'height', 'grid-template-columns', 'grid-template-rows'])

// Measure only the sanitized, filtered tree. Its grid may have fewer rows and
// its text may wrap differently once interactive controls are removed.
function measureReport(doc, clone, width) {
  const host = doc.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  host.style.cssText =
    'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout;'
  host.style.width = width + 'px'
  const report = doc.importNode(clone, true)
  host.attachShadow({ mode: 'closed' }).appendChild(report)
  doc.body.appendChild(host)
  try {
    return Math.ceil(Math.max(report.getBoundingClientRect().height, report.scrollHeight))
  } finally {
    host.remove()
  }
}

function themeColor(root, win, name) {
  const channels = win.getComputedStyle(root).getPropertyValue(name).trim().split(/\s+/)
  return channels.length === 3 && channels.every((s) => /^\d{1,3}$/.test(s) && Number(s) <= 255)
    ? 'rgb(' + channels.join(', ') + ')'
    : null
}

function opaqueBackground(root, win) {
  const theme = themeColor(root, win, '--ui-bg')
  if (theme) return theme
  for (let el = root; el; el = el.parentElement) {
    const bg = win.getComputedStyle(el).backgroundColor
    if (/^rgb\([\d.,\s]+\)$/.test(bg)) return bg
  }
  return 'rgb(255, 255, 255)'
}

function textNode(doc, tag, text, attrs = {}) {
  const node = doc.createElementNS(SVG, tag)
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value))
  node.textContent = text
  return node
}

function cleanPaint(value, root, ids) {
  // Never copy a URL-bearing CSS value unless every URL is a fragment of this exported root.
  if (!value || !/url\s*\(|image-set\s*\(|image\s*\(|cross-fade\s*\(|paint\s*\(/i.test(value))
    return value
  if (
    !/url\s*\(/i.test(value) ||
    /image-set\s*\(|cross-fade\s*\(|paint\s*\(|image\s*\(/i.test(value)
  )
    throw new Error('OV_EXPORT_EXTERNAL_RESOURCE')
  const localFragments = []
  const remainder = value.replace(/url\(\s*["']?([^)'"]+)["']?\s*\)/gi, (_all, raw) => {
    const url = new URL(raw.trim(), root.ownerDocument.baseURI)
    const page = new URL(root.ownerDocument.URL)
    const id = decodeURIComponent(url.hash.slice(1))
    if (
      url.origin !== page.origin ||
      url.pathname !== page.pathname ||
      url.search !== page.search ||
      !ids.has(id) ||
      !/^[\w:.-]+$/.test(id)
    )
      throw new Error('OV_EXPORT_EXTERNAL_RESOURCE')
    localFragments.push('url("#' + id + '")')
    return ''
  })
  if (remainder.trim() || localFragments.length !== 1)
    throw new Error('OV_EXPORT_EXTERNAL_RESOURCE')
  return localFragments[0]
}

function raster(el, doc) {
  const src = el.currentSrc || el.getAttribute('src') || ''
  if (el.localName === 'img' && rasterData.test(src)) return src
  if (el.localName === 'canvas') return el.toDataURL('image/png')
  const url = new URL(src, doc.baseURI)
  if (!src || url.origin !== new URL(doc.URL).origin || !el.complete || !el.naturalWidth)
    throw new Error('OV_EXPORT_IMAGE_UNAVAILABLE')
  const canvas = doc.createElement('canvas')
  canvas.width = el.naturalWidth
  canvas.height = el.naturalHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('OV_EXPORT_CANVAS')
  context.drawImage(el, 0, 0)
  return canvas.toDataURL('image/png')
}

// SVG içinde ölçü çubuğu çizilmez. Aynı oranı iki düz kutu gösterir.
function bar(el, css, model, root, win) {
  const number = (name, fallback) => {
    const value = Number.parseFloat(el.getAttribute(name))
    return Number.isFinite(value) ? value : fallback
  }
  const min = number('min', 0)
  const range = number('max', 1) - min
  const share = range > 0 ? Math.min(1, Math.max(0, (number('value', 0) - min) / range)) : 0
  const measured = el.getBoundingClientRect().width
  const outer = model.createElementNS(HTML, 'div')
  outer.style.cssText =
    'display:block;box-sizing:border-box;height:8px;border-radius:4px;overflow:hidden;background-color:rgb(203,213,225)'
  outer.style.width = measured > 0 ? measured + 'px' : '100%'
  for (const key of ['margin', 'align-self', 'justify-self', 'flex-shrink', 'grid-column', 'order'])
    if (css.getPropertyValue(key)) outer.style.setProperty(key, css.getPropertyValue(key))
  const inner = model.createElementNS(HTML, 'div')
  inner.style.height = '100%'
  inner.style.width = Math.round(share * 10_000) / 100 + '%'
  inner.style.backgroundColor = /^rgba?\(/.test(css.accentColor)
    ? css.accentColor
    : themeColor(root, win, '--ui-accent') || 'rgb(51, 65, 85)'
  outer.appendChild(inner)
  return outer
}

function snapshot(root, options) {
  const doc = root?.ownerDocument
  if (!doc || !root.isConnected || root.closest('[hidden],[inert]'))
    throw new Error('OV_EXPORT_UNAVAILABLE')
  const win = doc.defaultView,
    ids = new Set(Array.from(root.querySelectorAll('[id]'), (e) => e.id))
  const rect = root.getBoundingClientRect()
  const width = Math.ceil(rect.width || root.clientWidth)
  const sourceHeight = Math.ceil(Math.max(rect.height, root.scrollHeight))
  if (!width || !sourceHeight) throw new Error('OV_EXPORT_EMPTY')
  const model = doc.implementation.createDocument(SVG, 'svg', null)
  const labels = []
  function copy(el) {
    if (el.nodeType === 3) return model.createTextNode(el.data)
    if (
      el.nodeType !== 1 ||
      skip.has(el.localName) ||
      // Rakamlar gölge ağaçtadır. Görünen değer yanındaki metindir.
      el.localName === 'number-flow-react' ||
      el.hasAttribute('hidden') ||
      el.hasAttribute('inert') ||
      el.hasAttribute('data-ov-export-exclude')
    )
      return null
    const css = win.getComputedStyle(el)
    if (
      css.display === 'none' ||
      css.visibility === 'hidden' ||
      css.visibility === 'collapse' ||
      el.classList.contains('ov-sr-only') ||
      el.classList.contains('sr-only')
    )
      return null
    const tag = el.localName,
      vector = el.namespaceURI === SVG
    if (vector && !svgTags.has(tag)) throw new Error('OV_EXPORT_UNSUPPORTED_SVG')
    if (tag === 'meter' || tag === 'progress') {
      const drawn = bar(el, css, model, root, win)
      const label = el.getAttribute('aria-label')
      if (label) {
        drawn.setAttribute('aria-label', label)
        labels.push(label)
      }
      return drawn
    }
    if (tag === 'input' && ['hidden', 'password', 'file'].includes(el.type)) return null
    let out
    if (tag === 'img' || tag === 'canvas') {
      out = model.createElementNS(HTML, 'img')
      out.setAttribute('src', raster(el, doc))
      if (el.alt) out.setAttribute('alt', el.alt)
    } else {
      out = model.createElementNS(
        vector ? SVG : HTML,
        vector ? tag : htmlTags.has(tag) ? tag : 'span',
      )
      if (vector) {
        for (const key of svgAttrs)
          if (el.hasAttribute(key)) out.setAttribute(key, el.getAttribute(key))
        if (tag === 'use') {
          const href =
            el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
          if (!href?.startsWith('#') || !ids.has(href.slice(1)))
            throw new Error('OV_EXPORT_EXTERNAL_RESOURCE')
          out.setAttribute('href', href)
        }
      }
      if (tag === 'select') out.textContent = el.selectedOptions[0]?.textContent || ''
      else if (tag === 'textarea' || tag === 'input') out.textContent = el.value
      else
        for (const child of el.childNodes) {
          const clone = copy(child)
          if (clone) out.appendChild(clone)
        }
    }
    const layout = !vector && el.computedStyleMap?.()
    for (const key of vector ? [...styles, ...graphicStyles] : styles) {
      const value =
        (layout && flowProperties.has(key) && layout.get(key)?.toString()) ||
        css.getPropertyValue(key) ||
        (vector && graphicStyles.includes(key) ? el.getAttribute(key) : '')
      if (value) out.style.setProperty(key, cleanPaint(value, root, ids))
    }
    if (
      !vector &&
      css.display.includes('grid') &&
      (el === root || out.childElementCount !== el.childElementCount)
    ) {
      // getComputedStyle returns used pixel tracks, even for implicit auto rows.
      out.style.gridTemplateRows = 'none'
      out.style.gridAutoRows = 'auto'
      out.style.height = 'auto'
      out.style.alignContent = 'start'
    }
    if (el === root) {
      if (css.display === 'block') out.style.display = 'flow-root'
      out.style.margin = '0'
      out.style.position = 'relative'
      out.style.inset = 'auto'
      out.style.transform = 'none'
      // A presentation root can be viewport-sized and scrolled. Expand the exported
      // root to the measured report size so the lower widgets aren't clipped.
      out.style.boxSizing = 'border-box'
      out.style.width = width + 'px'
      out.style.height = 'auto'
      out.style.minHeight = '0'
      out.style.maxHeight = 'none'
      out.style.overflow = 'visible'
    }
    if (el.classList.contains('ov-enter')) {
      out.style.opacity = '1'
      out.style.transform = 'none'
    }
    if (el.matches('.gx-flow-number[data-flow] > span')) out.style.opacity = '1'
    if (el.classList.contains('ov-line')) out.style.strokeDashoffset = '0'
    if (el.hasAttribute('aria-label')) {
      const label = el.getAttribute('aria-label')
      out.setAttribute('aria-label', label)
      if (el.getAttribute('role') === 'img') labels.push(label)
    }
    for (const attr of ['dir', 'lang', 'colspan', 'rowspan'])
      if (el.hasAttribute(attr)) out.setAttribute(attr, el.getAttribute(attr))
    return out
  }
  const copyRoot = copy(root)
  if (!copyRoot) throw new Error('OV_EXPORT_EMPTY')
  const contentHeight = measureReport(doc, copyRoot, width) || sourceHeight
  copyRoot.style.height = contentHeight + 'px'
  const en = (root.closest('[lang]')?.lang || doc.documentElement.lang || 'tr').startsWith('en')
  const title = String(options.title || (en ? 'Overview' : 'Genel bakış'))
  const scope =
    { project: en ? 'Project' : 'Proje', mine: en ? 'My work' : 'İşlerim' }[options.scope] ||
    String(options.scope || '—')
  const meta = [
    (en ? 'Date range' : 'Tarih aralığı') +
      ' · ' +
      [options.from, options.to]
        .map((day) => (day ? formatDocumentDate(day, { timeZone: 'UTC' }) : '—'))
        .join(' – '),
    (en ? 'Scope' : 'Kapsam') + ' · ' + scope,
    (en ? 'Data as of' : 'Veri zamanı') +
      ' · ' +
      (options.asOf ? formatDocumentDateTime(options.asOf) : '—'),
  ]
  const headingHeight = 108 + STRIP,
    height = contentHeight + headingHeight + STRIP
  if (width > 32767 || height > 32767 || height * width > 40_000_000)
    throw new Error('OV_EXPORT_TOO_LARGE')
  const svg = model.documentElement
  for (const [key, value] of Object.entries({
    width,
    height,
    viewBox: '0 0 ' + width + ' ' + height,
    role: 'img',
    'aria-labelledby': 'ov-export-title ov-export-desc',
  }))
    svg.setAttribute(key, value)
  svg.appendChild(textNode(model, 'title', title, { id: 'ov-export-title' }))
  const accessibleText = (copyRoot.textContent || '').replace(/\s+/g, ' ').trim()
  svg.appendChild(
    textNode(model, 'desc', [options.marking, ...meta, accessibleText, ...labels].join('\n'), {
      id: 'ov-export-desc',
    }),
  )
  const bg = model.createElementNS(SVG, 'rect')
  bg.setAttribute('width', width)
  bg.setAttribute('height', height)
  bg.setAttribute('fill', opaqueBackground(root, win))
  svg.appendChild(bg)
  const color = win.getComputedStyle(root).color || '#19202d'
  ;[title, ...meta].forEach((s, i) =>
    svg.appendChild(
      textNode(model, 'text', s, {
        x: 12,
        y: STRIP + 22 + 21 * i,
        fill: color,
        'font-family': 'sans-serif',
        'font-size': i ? 13 : 17,
      }),
    ),
  )
  // Gizlilik işareti çıktının üstünde ve altında durur.
  for (const y of [0, height - STRIP])
    svg.appendChild(
      textNode(model, 'text', options.marking, {
        x: width / 2,
        y: y + 19,
        fill: color,
        'text-anchor': 'middle',
        'font-family': 'sans-serif',
        'font-size': 13,
        'font-weight': 700,
      }),
    )
  const foreign = model.createElementNS(SVG, 'foreignObject')
  for (const [k, v] of Object.entries({ x: 0, y: headingHeight, width, height: contentHeight }))
    foreign.setAttribute(k, v)
  foreign.appendChild(copyRoot)
  svg.appendChild(foreign)
  return { xml: new win.XMLSerializer().serializeToString(svg), width, height, doc, en }
}

async function png({ xml, width, height, doc }) {
  const img = new doc.defaultView.Image()
  await new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = () => reject(new Error('OV_EXPORT_IMAGE_DECODE'))
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
  })
  const canvas = doc.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('OV_EXPORT_CANVAS')
  ctx.drawImage(img, 0, 0)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.size && blob.type === 'image/png'
          ? resolve(blob)
          : reject(new Error('OV_EXPORT_PNG')),
      'image/png',
    ),
  )
}

const fileName = (title) =>
  String(title || 'GITSIS')
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .trim()
    .replace(/[\s.]+/g, '_')
    .slice(0, 80) || 'GITSIS'

/**
 * Tarayıcıda üretilen çıktıdan önce çağrılır. Sunucu yetkiye bakar, çıktıyı denetim kaydına yazar
 * ve aynı kayıtların özetini gizlilik derecesiyle döndürür. Derece yoksa çıktı üretilmez.
 * `field`: report-pdf, overview-png veya overview-svg.
 */
export async function prepareOverviewExport(projectId, field, { from, to, scope, actorId }) {
  const data = await get(
    `/projects/${encodeURIComponent(projectId)}/overview/export`,
    { field, from, to, scope },
    { expectedActorId: actorId },
  )
  if (!isValidClearanceLevel(data?.marking)) throw new Error('OV_EXPORT_MARKING')
  return data
}

/** `options.marking`: çizilecek gizlilik şeridinin metni. Zorunludur. */
export async function exportOverview(element, options = {}) {
  const format = options.format || 'png'
  if (!['png', 'svg'].includes(format)) throw new Error('OV_EXPORT_FORMAT')
  if (!options.marking) throw new Error('OV_EXPORT_MARKING')
  const scopeIdentity = () =>
    [
      element?.dataset.projectId,
      element?.dataset.userId,
      element?.dataset.scope,
      element?.dataset.asOf,
      element?.dataset.from,
      element?.dataset.to,
      element?.ownerDocument.URL,
    ].join('|')
  const identity = scopeIdentity()
  // Derece sorulurken kapsam ya da tarih değişmiş olabilir.
  for (const key of ['scope', 'from', 'to', 'asOf'])
    if (element?.dataset[key] && options[key] && element.dataset[key] !== options[key])
      throw new Error('OV_EXPORT_SCOPE_CHANGED')
  const captured = snapshot(element, options),
    { doc } = captured
  let blob
  if (format === 'svg') blob = new Blob([captured.xml], { type: 'image/svg+xml;charset=utf-8' })
  else {
    // The workspace may reuse the same root when permissions or filters change.
    // Observe the report content while the browser decodes the image.
    let changed = false
    const observer = new doc.defaultView.MutationObserver(() => {
      changed = true
    })
    const widgets = element.querySelector('.ov-widget-grid')
    const report = widgets || element
    observer.observe(report, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['hidden', 'inert', 'aria-hidden'],
    })
    try {
      blob = await png(captured)
      if (
        changed ||
        observer.takeRecords().length ||
        !report.isConnected ||
        !element.contains(report)
      )
        throw new Error('OV_EXPORT_SCOPE_CHANGED')
    } finally {
      observer.disconnect()
    }
  }
  if (!element.isConnected || identity !== scopeIdentity())
    throw new Error('OV_EXPORT_SCOPE_CHANGED')
  const url = URL.createObjectURL(blob)
  const revoke = URL.revokeObjectURL.bind(URL)
  try {
    const a = doc.createElement('a')
    a.href = url
    a.download =
      fileName(options.title) +
      (captured.en ? '_Detailed_Analysis_' : '_Ayrintili_Analiz_') +
      localDay() +
      '.' +
      (format === 'svg' ? 'accessible.svg' : 'png')
    doc.body.appendChild(a)
    try {
      a.click()
    } finally {
      a.remove()
    }
  } finally {
    setTimeout(() => revoke(url), 0)
  }
  return blob
}
export const exportOverviewSvg = (element, options) =>
  exportOverview(element, { ...options, format: 'svg' })
export default exportOverview
