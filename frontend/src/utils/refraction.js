// ============================================================================
//  refraction.js — Camın kenarındaki ışık kırılması (DESIGN_SYSTEM.md §4.4).
//  Yuvarlatılmış dikdörtgenin kalın kenarı arkasındakini su damlası gibi büyütür ve büker; orta
//  bölüm birebir geçer. `backdrop-filter: url(#…)` yalnız Chromium'da çizilir; öbürlerinde CSS'teki
//  hafif bulanıklık kalır.
//  Tek anahtar: <html data-glass="soft"> kırılmayı her yerde kapatır (yavaş ekran kartı).
// ============================================================================
import { themeTraits } from './themeTraits.js'

// Aynı anda kırılma alan en çok yüzey ve öğe seçicileri, önem sırasıyla.
export const MAX_SURFACES = 14
const SURFACES = [
  '.gx-topbar > :is(.gx-bar-brand, .gx-project-switch, .gx-bar-crumbs, .gx-search-trigger, .gx-bar-user)',
  '.gx-content > .gx-subnav',
  '.gx-map-page > .gx-page-bar > :not(:empty, .gx-page-count)',
  '[data-testid="pt-page"] > .gx-page-bar > .gx-tabs',
  '.gx-shell .gx-rail',
  '.gx-admin > .gx-admin-rail',
  '.gx-projects > header > div',
  '.gx-map-zoom, .gx-map-mini',
  '.gx-group',
]
const SVG = 'http://www.w3.org/2000/svg'
// Haritada 128 "kayma yok" demektir. Alfa kanalı sıfıra yaklaşmasın diye genlik 80'de durur.
const SWING = 80

/**
 * Kenardan `t` (0 = kenar, 1 = eğimin bittiği yer) uzaklıkta örneğin ne kadar içeriden alınacağı,
 * eğim genişliğinin katı olarak. S eğrisinin eğimi hep -1'den büyüktür: görüntü büyür ama ters
 * dönmez. En dıştaki ince dudak daha derinden örnek alır ve parlak kenarı verir.
 */
export function bend(t) {
  if (t >= 1) return 0
  const x = Math.max(0, t)
  const curve = 0.46 * (1 - x * x * (3 - 2 * x))
  const lip = x < 0.08 ? 0.3 * (1 - x / 0.08) ** 2 : 0
  return curve + lip
}
const PEAK = bend(0) + 0.06

/**
 * Kenar haritası: x kayması gri tonda, y kayması saydamlıkta. İki kanal da geniş renkli ekranın
 * renk dönüşümünden etkilenmez; kırmızı ve yeşil kullanılsaydı görüntü burulurdu.
 */
export function edgeMap(width, height, radius, rim) {
  const data = new Uint8ClampedArray(width * height * 4)
  const table = Array.from({ length: 129 }, (_, i) => bend(i / 128) / PEAK)
  const r = Math.min(Math.max(radius, rim), width / 2, height / 2)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const px = x + 0.5 - width / 2
      const py = y + 0.5 - height / 2
      const qx = Math.abs(px) - width / 2 + r
      const qy = Math.abs(py) - height / 2 + r
      let nx = 0
      let ny = 0
      let depth
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1
        depth = r - len
        nx = (qx / len) * Math.sign(px)
        ny = (qy / len) * Math.sign(py)
      } else if (qx > qy) {
        depth = r - qx
        nx = Math.sign(px)
      } else {
        depth = r - qy
        ny = Math.sign(py)
      }
      const t = Math.min(1, Math.max(0, depth / rim))
      const push = table[Math.round(t * 128)]
      // Düz kenar ölü durmasın: uzun eksende merkeze doğru küçük eğim.
      const lean = (1 - t) * 0.06
      const sx = nx * push + (nx ? 0 : (px / (width / 2)) * lean)
      const sy = ny * push + (ny ? 0 : (py / (height / 2)) * lean)
      data[i] = data[i + 1] = data[i + 2] = 128 - sx * SWING
      data[i + 3] = 128 - sy * SWING
    }
  return data
}

const maps = new Map()
function mapUrl(width, height, radius, rim) {
  const key = [width, height, radius, rim].join('x')
  if (!maps.has(key)) {
    if (maps.size > 40) maps.delete(maps.keys().next().value)
    // Büyük yüzeyin haritası yarı çözünürlükte üretilir; eğri yumuşak olduğu için fark görünmez.
    const k = width * height > 24000 ? 0.5 : 1
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(width * k)
    canvas.height = Math.round(height * k)
    const data = edgeMap(canvas.width, canvas.height, radius * k, rim * k)
    canvas.getContext('2d').putImageData(new ImageData(data, canvas.width, canvas.height), 0, 0)
    maps.set(key, canvas.toDataURL())
  }
  return maps.get(key)
}

const node = (name, attrs, children = []) => {
  const el = document.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
  el.append(...children)
  return el
}
const channel = (input, keep, result) =>
  node('feColorMatrix', {
    in: input,
    type: 'matrix',
    values: `${keep[0]} 0 0 0 0  0 ${keep[1]} 0 0 0  0 0 ${keep[1]} 0 0  0 0 0 1 0`,
    result,
  })

/** Eğimin genişliği: ince kapsülde yazıya girmez, büyük panelde kalın camdır. */
export const rimOf = (width, height) =>
  Math.max(11, Math.min(40, Math.round(Math.min(width, height) * 0.33)))

let host
let serial = 0
/**
 * Ölçüye özel süzgeç kurar, `url(#…)` değerini ve kaldırma işlevini döndürür. Harita süzgeç
 * bölgesine, bölge de öğeye uyar: öğe şekil değiştirirken hiçbir değer yeniden yazılmaz.
 */
export function createLens(width, height, radius, { frost = 2, rim, prism = 0, reach = 1 } = {}) {
  if (!host?.isConnected) {
    host = node('svg', { 'aria-hidden': 'true', width: 0, height: 0, 'data-glass-filters': '' })
    host.style.cssText = 'position:absolute;pointer-events:none'
    document.body.append(host)
  }
  const id = `gx-lens-${++serial}`
  const edge = rim || Math.round(rimOf(width, height) * reach)
  const scale = (edge * PEAK * 255) / SWING
  const shift = (amount, result) =>
    node('feDisplacementMap', {
      in: 'light',
      in2: 'map',
      scale: amount,
      xChannelSelector: 'R',
      yChannelSelector: 'A',
      result,
    })
  const parts = [
    node('feImage', {
      href: mapUrl(width, height, radius, edge),
      preserveAspectRatio: 'none',
      result: 'map',
    }),
    node('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: frost, result: 'light' }),
    shift(scale, 'bent'),
  ]
  // Renk ayrışması: kırmızı maviden biraz fazla bükülür, yalnız kenarda görünür.
  if (prism)
    parts.push(
      shift(scale * (1 + prism), 'far'),
      channel('far', [1, 0], 'red'),
      channel('bent', [0, 1], 'cold'),
      node('feComposite', { in: 'red', in2: 'cold', operator: 'arithmetic', k2: 1, k3: 1 }),
    )
  const filter = node(
    'filter',
    {
      id,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB',
    },
    parts,
  )
  host.append(filter)
  return { url: `url(#${id})`, remove: () => filter.remove() }
}

const chromium = () =>
  Boolean(navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium')) &&
  globalThis.CSS?.supports?.('backdrop-filter', 'url(#a)')

const quiet = () =>
  [
    '(prefers-reduced-transparency: reduce)',
    '(prefers-contrast: more)',
    '(forced-colors: active)',
  ].some((query) => window.matchMedia?.(query).matches)

export const refracts = () =>
  themeTraits().glass && chromium() && !quiet() && document.documentElement.dataset.glass !== 'soft'

// Büyüyerek açılan katmanda dönüşümden etkilenmeyen ölçü; SVG'de offsetWidth yoktur.
const sizeOf = (el) => {
  const box = el.offsetWidth == null ? el.getBoundingClientRect() : null
  return {
    width: Math.round(box ? box.width : el.offsetWidth),
    height: Math.round(box ? box.height : el.offsetHeight),
  }
}

/** Cam yüzeylerini izler: boyutu oturan yüzeye mercek takar, kalkanınkini siler. */
export function watchGlass() {
  const root = document.documentElement
  const lenses = new Map()
  const isDark = () => root.classList.contains('dark')
  let timer = 0
  let stopped = false
  const drop = (el) => {
    lenses.get(el)?.lens.remove()
    lenses.delete(el)
    el.style.removeProperty('--gx-lens')
  }
  // Boyut değişirken eski harita öğeyle birlikte gerilir; durunca ölçüsüne göre yenilenir.
  const sizes = new ResizeObserver((entries) => {
    const changed = entries.some(({ target }) => {
      const have = lenses.get(target)
      const size = sizeOf(target)
      return have && (have.width !== size.width || have.height !== size.height)
    })
    if (changed) later(160)
  })
  const fit = (el) => {
    const { width, height } = sizeOf(el)
    if (width < 24 || height < 24 || width * height > 460000) return
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0
    const old = lenses.get(el)
    const dark = isDark()
    // Noktalı zeminin üstündeki harita araçlarında renk ayrışması benek gibi görünür.
    const own = el.matches('.gx-map-zoom, .gx-map-mini') ? { frost: 2, prism: 0 } : null
    const lens = createLens(width, height, radius, dark ? { ...CLEAR, ...own } : undefined)
    lenses.set(el, { lens, width, height, dark })
    el.style.setProperty('--gx-lens', lens.url)
    old?.lens.remove()
  }
  const scan = () => {
    timer = 0
    if (stopped) return
    if (!refracts()) {
      for (const el of [...lenses.keys()]) drop(el)
      return
    }
    const found = SURFACES.flatMap((selector) => [...document.querySelectorAll(selector)])
    // Pencere açılınca arkadaki cam merceğini korur; kapanınca yeniden kurulurken parlayıp sönmez.
    const shown = found.filter((el) => el.getClientRects().length)
    const free = shown.filter((el) => !el.closest('[inert]'))
    const kept = shown.filter((el) => lenses.has(el) && !free.includes(el))
    const wanted = new Set([...free, ...kept].slice(0, MAX_SURFACES))
    for (const el of [...lenses.keys()])
      if (!wanted.has(el)) {
        sizes.unobserve(el)
        drop(el)
      }
    for (const el of wanted) {
      const have = lenses.get(el)
      const size = sizeOf(el)
      if (
        !have ||
        have.dark !== isDark() ||
        have.width !== size.width ||
        have.height !== size.height
      )
        fit(el)
      if (!have) sizes.observe(el)
    }
  }
  const later = (wait = 60) => {
    clearTimeout(timer)
    timer = setTimeout(scan, wait)
  }
  // Tema değişince hemen, sayfa içi değişiklikte toplu taranır.
  const changes = new MutationObserver((records) => {
    if (records.some((r) => r.type === 'attributes')) scan()
    else if (!timer) later()
  })
  changes.observe(document.body, { childList: true, subtree: true })
  changes.observe(root, { attributeFilter: ['class', 'data-palette', 'data-glass'] })
  scan()
  return () => {
    stopped = true
    clearTimeout(timer)
    changes.disconnect()
    sizes.disconnect()
    for (const el of [...lenses.keys()]) drop(el)
    // Öbür temaya geçince sayfada boş süzgeç kabı kalmaz.
    if (!host?.childElementCount) host?.remove()
  }
}

/** Koyu camda bulanıklık yok denecek kadar azdır; kenar daha geniş büker ve ışığı hafifçe ayırır. */
const CLEAR = { frost: 0.25, prism: 0.12, reach: 1.45 }

const KEY = 'gitsis_glass'
/**
 * Kaydırma sırasında kare süresini ölçer. Üç kaydırmada ortanca kare 24 ms'yi aşarsa kırılma bu
 * tarayıcıda kapanır; cam bulanık kalır. Sonuç saklanır, silinince yeniden ölçülür.
 */
export function watchFrames() {
  const root = document.documentElement
  try {
    if (localStorage.getItem(KEY) === 'soft') root.dataset.glass = 'soft'
  } catch {
    /* Saklama kapalıysa her açılışta yeniden ölçülür. */
  }
  let last = 0
  let frame = 0
  let slow = 0
  let gaps = []
  const tick = (now) => {
    if (last) gaps.push(now - last)
    last = now
    if (gaps.length < 24) {
      frame = requestAnimationFrame(tick)
      return
    }
    frame = last = 0
    const middle = gaps.sort((a, b) => a - b)[12]
    gaps = []
    slow = middle > 24 ? slow + 1 : 0
    if (slow < 3) return
    root.dataset.glass = 'soft'
    try {
      localStorage.setItem(KEY, 'soft')
    } catch {
      /* Bu oturumda yine de kapanır. */
    }
  }
  const onScroll = () => {
    if (!frame && refracts() && !document.hidden) frame = requestAnimationFrame(tick)
  }
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  return () => {
    window.removeEventListener('scroll', onScroll, { capture: true })
    cancelAnimationFrame(frame)
    delete root.dataset.glass
  }
}
