import { leaveMenuSurface } from './menuSurface.js'
import { raise } from './topLayer.js'
// ============================================================================
//  glassMotion.js — Modern temanın cam yüzeyi ve yaylı hareketi (DESIGN_SYSTEM.md §4.4, §9).
//  Öbür temalarda hiçbir şey yapmaz: her işlev önce themeTraits().glass değerine bakar.
//  Cam biçimini ölçüsüyle, içerik dönüşümle değiştirir; tıklamayı ve klavyeyi bekletmez.
// ============================================================================
import { motionDuration } from './motionTempo.js'
import { themeMs } from './motion.js'
import { useCallback, useLayoutEffect } from 'react'
import { canMove } from './navigationMotion.js'
import { applySelection, refracts } from './refraction.js'
import { themeTraits, useThemeTraits } from './themeTraits.js'

const FALLBACK = 'cubic-bezier(0.3, 1.35, 0.5, 1)'
const token = (name) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || ''

/** CSS'teki yay eğrisi; linear() desteklenmiyorsa ona en yakın cubic-bezier. */
export function spring(name = '--ui-spring') {
  const curve = token(name)
  return globalThis.CSS?.supports?.('transition-timing-function', curve) ? curve : FALLBACK
}

const live = () => themeTraits().glass && canMove()

/**
 * Yazının üstünde duran, altındakini büken cam mercek. Camda ölçekleme canlandırılmaz (kırılma bir
 * kare kaybolur); biçim değişimi genişlik, yükseklik ve konumla yapılır.
 */
export function liftLens(box) {
  if (!live() || !box.width) return null
  const width = Math.round(box.width) + 14
  const height = Math.round(box.height) + 12
  const el = document.createElement('span')
  el.className = 'gx-lens'
  el.setAttribute('aria-hidden', 'true')
  const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  const frame = (x = 0, wide = 1, tall = 1) => ({
    left: `${middle.x + x - (width * wide) / 2}px`,
    top: `${middle.y - (height * tall) / 2}px`,
    width: `${width * wide}px`,
    height: `${height * tall}px`,
  })
  Object.assign(el.style, frame())
  document.body.append(el)
  applySelection(el)
  el.animate([frame(0, 0.9, 0.76), frame()], { duration: motionDuration(220), easing: spring() })
  el.animate([{ opacity: 0 }, { opacity: 1 }], motionDuration(90))
  const remove = () => {
    el.remove()
  }
  let x = 0
  return {
    el,
    frame,
    remove,
    /** Hızla birlikte yatayda uzar, dikeyde incelir. */
    move(next) {
      const pull = Math.min(0.18, Math.abs(next - x) / 70)
      x = next
      Object.assign(el.style, frame(next, 1 + pull, 1 - pull * 0.22))
    },
    drop() {
      el.animate([frame(x), frame(x, 0.9, 0.74)], {
        duration: motionDuration(150),
        fill: 'forwards',
      })
      const end = el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: motionDuration(150),
        fill: 'forwards',
      })
      end.onfinish = end.oncancel = remove
    },
  }
}

/** Seçim göstergesi eski yerinden damla gibi esneyerek kayar; yolda mercek olur. */
export function glide(from, to, target) {
  if (!live() || !from?.width || !to.width) return
  const slide = themeMs('--ot-sure-sayfa', motionDuration(287))
  if (refracts()) {
    const lens = liftLens(to)
    const shift = from.left + from.width / 2 - to.left - to.width / 2
    const start = from.width / to.width
    target.animate(
      [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }],
      (slide * 240) / 287,
    )
    const run = lens.el.animate(
      [
        lens.frame(shift, start, 0.9),
        { ...lens.frame(shift * 0.45, start * 0.6 + 0.62, 0.84), offset: 0.35 },
        lens.frame(),
      ],
      { duration: slide, easing: spring('--ui-spring-soft') },
    )
    run.onfinish = () => lens.drop()
    run.oncancel = lens.remove
    return
  }
  const shift = `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})`
  target.animate(
    [
      { transform: shift, scale: '1 1' },
      { scale: '1.06 0.84', offset: 0.3 },
      { transform: 'none', scale: '1 1' },
    ],
    { duration: slide, easing: spring() },
  )
}

/**
 * Yeni sayfanın içeriği hafifçe yükselerek gelir; kaydırma alanı ve kabuk yerinde kalır. Soluklaşma
 * yoktur: saydamlık değişirken tarayıcı içerideki camı çizmez, cam sonradan ton değiştirir.
 */
export function arrive(main) {
  if (!live() || !main) return
  // Doküman açılıp kapanırken pencerenin kendi hareketi vardır; ikisi birden zıplama gibi görünür.
  if (main.querySelector(':scope > :is([data-window-flight], .gx-window-map[inert])')) return
  for (const child of main.children)
    child.animate?.([{ transform: 'translateY(6px)' }, { transform: 'none' }], {
      duration: themeMs('--ot-sure-sayfa', motionDuration(220)),
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    })
}

/** Açılır katman, düğmesinden büyüsün diye dönüşüm merkezi. */
export function setOrigin(popup, anchor, left, top) {
  const x = anchor.left + (anchor.width || 0) / 2 - left
  popup.style.setProperty('--gx-origin', `${x}px ${anchor.top >= top ? '100%' : '0%'}`)
}

// Kapanan katmanın etkisiz görüntüsü: odak alamaz, okuyucuya görünmez, kimlik taşımaz.
function leave(node) {
  if (node.hasAttribute('data-menu-frame')) return leaveMenuSurface(node)
  if (!live() || node.style.visibility === 'hidden') return
  const box = node.getBoundingClientRect()
  if (!box.width) return
  const copy = node.cloneNode(true)
  for (const el of [copy, ...copy.querySelectorAll('*')])
    for (const name of ['id', 'name', 'for', 'data-testid', 'autofocus', 'aria-controls'])
      el.removeAttribute(name)
  copy.setAttribute('aria-hidden', 'true')
  copy.setAttribute('inert', '')
  copy.classList.add('gx-leaving')
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${box.left}px`,
    top: `${box.top}px`,
    right: 'auto',
    bottom: 'auto',
    width: `${node.offsetWidth}px`,
    height: `${node.offsetHeight}px`,
    margin: '0',
  })
  node.parentElement?.closest('[data-leave-host]')?.append(copy)
  if (!copy.isConnected) document.body.append(copy)
  if (copy.hasAttribute('popover')) raise(copy)
  // The original filter is collected as the portal unmounts. The closing copy uses CSS glass.
  copy.removeAttribute('data-panel-lens')
  copy.style.removeProperty('--panel-lens')
  const done = () => copy.remove()
  // Bildirim camdır, ölçeklenmez; yukarı çekilir.
  const toast = copy.classList.contains('gx-toast')
  // Menü düğmesine geri küçülür; cam ve yazı birlikte, son anda solar; boş kutu kalmaz.
  if (!toast) {
    const shrink = {
      duration: motionDuration(220),
      easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)',
      fill: 'forwards',
    }
    for (const row of copy.children)
      row.animate([{ opacity: 1 }, { opacity: 0 }], {
        delay: motionDuration(90),
        duration: motionDuration(130),
        fill: 'forwards',
      })
    copy.animate([{ opacity: 1 }, { opacity: 0 }], {
      delay: motionDuration(130),
      duration: motionDuration(90),
      fill: 'forwards',
    })
    const run = copy.animate([{ transform: 'none' }, { transform: 'scale(.91,.88)' }], shrink)
    run.onfinish = run.oncancel = done
    return
  }
  const run = copy.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(-28px)' },
    ],
    {
      duration: themeMs('--ot-sure', motionDuration(150)),
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    },
  )
  run.onfinish = run.oncancel = done
}

/** `open` kapanınca ya da öğe kaldırılınca katman geldiği yere küçülerek gider. */
export function useLeaveMotion(open, ref) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!open || !node) return undefined
    return () => leave(node)
  }, [open, ref])
}

/** Koşullu çizilen katman için ref: öğe gövdeden çıkmadan hemen önce kapanışını oynatır. */
export function useLeavingRef(ref) {
  return useCallback(
    (node) => {
      if (!node && ref.current?.isConnected) leave(ref.current)
      ref.current = node
    },
    [ref],
  )
}

/**
 * Kabuk çubukları içeriğin üstünde yüzer; kapladıkları yükseklik ölçülür ve içerik o kadar
 * aşağıdan başlar (`--gx-bars`). Kaydırma başlayınca kök `data-scrolled` alır.
 */
export function useFloatingBars(root, pageKey) {
  const { glass } = useThemeTraits()
  // Sayfa değişirken ölçüler yerinde kalır: silinip yeniden yazılsaydı bütün sayfanın biçimi
  // her geçişte baştan hesaplanırdı.
  useLayoutEffect(() => {
    const shell = root.current
    if (!glass || !shell) return undefined
    return () => {
      document.documentElement.removeAttribute('data-dense')
      document.documentElement.removeAttribute('data-canvas')
      for (const name of ['data-map', 'data-behind', 'data-list', 'data-scrolled'])
        shell.removeAttribute(name)
      for (const name of ['--gx-topbar', '--gx-bars', '--gx-rail']) shell.style.removeProperty(name)
    }
  }, [glass, root])
  useLayoutEffect(() => {
    const shell = root.current
    if (!glass || !shell || typeof ResizeObserver !== 'function') return undefined
    const bars = () => shell.querySelectorAll('.gx-topbar, .gx-subnav')
    const rail = shell.querySelector('.gx-rail-slot') ?? shell.querySelector('.gx-rail')
    const main = shell.querySelector('#main-content')
    const write = (name, size) => {
      const value = `${size}px`
      if (shell.style.getPropertyValue(name) !== value) shell.style.setProperty(name, value)
    }
    // Önce bütün okumalar, sonra yazmalar: araya giren her okuma sayfanın tamamını yeniden hesaplatır.
    const measure = () => {
      let end = 0
      const top = shell.getBoundingClientRect().top
      for (const bar of bars()) end = Math.max(end, bar.getBoundingClientRect().bottom - top)
      const topbar = bars()[0]?.offsetHeight || 0
      const width = rail?.offsetWidth
      const scrolled = !main?.hidden && (main?.scrollTop || 0) > 2
      write('--gx-topbar', topbar)
      write('--gx-bars', Math.max(48, Math.round(end)))
      if (rail) write('--gx-rail', width)
      return scrolled
    }
    const onScroll = ({ target }) => {
      if (target.id === 'main-content' || target.hasAttribute?.('data-underlap'))
        shell.toggleAttribute('data-scrolled', target.scrollTop > 2)
    }
    // Sayfanın türü bir kez belirlenir. CSS'te :has() ile aransaydı her odak değişiminde bütün
    // sayfanın biçimi yeniden hesaplanırdı.
    const classify = () => {
      const has = (selector) => !main?.hidden && Boolean(main?.querySelector(selector))
      const map = has('.gx-window-map > .gx-map-page')
      shell.toggleAttribute('data-map', map)
      // Doküman haritanın üstünde büyürken yerleşim artık dokümanındır; inişte içerik kaymaz.
      shell.toggleAttribute('data-behind', has('.gx-window-map[data-window-backdrop]'))
      // Menü gövdeye çizilir, kabuğun içinde değildir: haritada olduğunu kökten öğrenir.
      document.documentElement.toggleAttribute('data-canvas', map)
      shell.toggleAttribute('data-list', has('.gx-list-head'))
      document.documentElement.toggleAttribute('data-dense', has('img, canvas, iframe, embed'))
    }
    classify()
    const content = new MutationObserver(classify)
    if (main && !main.hidden)
      content.observe(main, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-window-backdrop'],
      })
    shell.toggleAttribute('data-scrolled', measure())
    const sizes = new ResizeObserver(measure)
    bars().forEach((bar) => sizes.observe(bar))
    if (rail) sizes.observe(rail)
    shell.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      sizes.disconnect()
      content.disconnect()
      shell.removeEventListener('scroll', onScroll, { capture: true })
    }
  }, [glass, root, pageKey])
}

/** Pencerenin başlık ve düğme şeridi içeriğin üstünde durur; yükseklikleri gövdeye boşluk olur. */
export function useGlassDialog(open, ref) {
  const { glass } = useThemeTraits()
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!glass || !open || !dialog || typeof ResizeObserver !== 'function') return undefined
    const body = dialog.querySelector(':scope > .overflow-y-auto')
    if (!body) return undefined
    const bars = [body.previousElementSibling, body.nextElementSibling]
    const measure = () => {
      dialog.style.setProperty('--gx-head', `${bars[0]?.offsetHeight || 0}px`)
      dialog.style.setProperty('--gx-foot', `${bars[1]?.offsetHeight || 0}px`)
    }
    dialog.setAttribute('data-bars', '')
    measure()
    const sizes = new ResizeObserver(measure)
    for (const bar of bars) if (bar) sizes.observe(bar)
    return () => {
      sizes.disconnect()
      dialog.removeAttribute('data-bars')
      for (const name of ['--gx-head', '--gx-foot']) dialog.style.removeProperty(name)
    }
  }, [glass, open, ref])
}

/**
 * Tam yükseklik tablosunun kaydırma alanı sayfa başlığının altına uzar; satırlar camın altından
 * geçer. Başlık `gx-list-head` sınıfını taşımıyorsa tablo olduğu yerde kalır.
 */
export function useUnderlap(ref, enabled) {
  const { glass } = useThemeTraits()
  useLayoutEffect(() => {
    const list = ref.current
    const main = list?.closest('#main-content[data-fill="true"]')
    if (!glass || !enabled || !main || typeof ResizeObserver !== 'function') return undefined
    if (!main.querySelector('.gx-list-head')) return undefined
    let under = 0
    const measure = () => {
      const top = list.getBoundingClientRect().top - main.getBoundingClientRect().top
      under = Math.max(0, Math.round(top + under))
      main.style.setProperty('--gx-under', `${under}px`)
    }
    list.setAttribute('data-underlap', '')
    main.setAttribute('data-under', '')
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(main)
    sizes.observe(list.parentElement)
    return () => {
      sizes.disconnect()
      list.removeAttribute('data-underlap')
      main.removeAttribute('data-under')
      main.style.removeProperty('--gx-under')
    }
  }, [glass, enabled, ref])
}
