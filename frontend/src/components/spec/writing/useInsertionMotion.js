import { motionDuration, sure } from '../../../utils/motionTempo.js'
import { Component, useCallback, useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion } from '../../../utils/motion.js'
import { motionOff, onMotionStop } from '../liveEffects.js'

const rowSelector = '[role="treeitem"][data-node-id]'
const highlightMs = motionDuration(1100)
const visible = (box, view) =>
  box.height > 0 &&
  Math.min(box.bottom, view.bottom, window.innerHeight) > Math.max(box.top, view.top, 0) &&
  (box.right == null ||
    (box.right > Math.max(view.left, 0) && box.left < Math.min(view.right, window.innerWidth)))

function positions(root) {
  const boxes = new Map()
  const view = root.getBoundingClientRect()
  for (const el of root.querySelectorAll(rowSelector)) {
    const box = el.getBoundingClientRect()
    if (visible(box, view)) boxes.set(el.dataset.nodeId, box.top - view.top)
  }
  return boxes
}

// React eski satırları henüz değiştirmeden ölç. İstek sürerken yapılan kaydırma
// ve önceki eklemenin o anda ekranda olan ara konumu böylece ölçüme dahildir.
export class InsertionSnapshot extends Component {
  getSnapshotBeforeUpdate() {
    const { motion, byId } = this.props
    const state = motion.current
    const root = state?.scrollRef.current
    if (!root || !state.pending.size || prefersReducedMotion()) return null
    for (const id of state.pending) {
      if (byId.has(id)) return positions(root)
    }
    return null
  }

  componentDidUpdate(_previous, _state, before) {
    if (before && this.props.motion.current) this.props.motion.current.before = before
  }

  render() {
    return null
  }
}

const settle = 'cubic-bezier(0.2, 0.8, 0.24, 1)'
const openingMs = motionDuration(440)
const landingMs = motionDuration(560)
const shift = (y) => `translateY(${y}px)`
// İlk bölümde kırpma ve komşular aynı eğriyle ilerler. Üstteki %10 kırpma
// yukarıdan gelişi dengeler, alt kenar yalnız açılmış boşluk kadar görünür.
const entry = (origin) => [
  {
    transform: `translateY(calc(-10% + ${origin}px)) scaleX(0.976)`,
    opacity: 0,
    clipPath: 'inset(10% -4px 90% round 8px)',
    easing: settle,
  },
  {
    transform: 'translateY(1px) scaleX(1.003)',
    clipPath: 'inset(0 -4px 0 round 8px)',
    offset: openingMs / landingMs,
    easing: settle,
  },
  { transform: 'none', clipPath: 'inset(-4px round 8px)' },
]

function play(root, rows, ids, before, state, observeSize) {
  const view = root.getBoundingClientRect()
  const boxes = new Map()
  const added = []
  for (const el of rows) {
    if (!ids.has(el.dataset.nodeId) || el.hasAttribute('data-moved')) continue
    const box = el.getBoundingClientRect()
    if (!visible(box, view)) continue
    boxes.set(el, box)
    added.push(el)
  }
  if (!added.length) return

  // Önceki hareketin ekrandaki yeri 'before' içinde. Yeni hedefleri dönüşümsüz
  // ölç, tüm okumaları bitirince hareketleri aynı karede başlat.
  state.stop?.()
  const resting = new Map()
  for (const el of rows) {
    const id = el.dataset.nodeId
    if (!before?.has(id) || ids.has(id) || el.hasAttribute('data-moved')) continue
    boxes.set(el, el.getBoundingClientRect())
    resting.set(el, el.offsetTop)
  }
  const animations = []
  const edges = []
  const animate = (el, frames, options) => {
    const animation = el.animate?.(frames, { fill: 'backwards', ...options })
    if (animation) animations.push(animation)
  }
  const edge = (el, name) => {
    if (
      !el?.matches(rowSelector) ||
      ids.has(el.dataset.nodeId) ||
      el.matches('[data-enter], [data-moved]') ||
      (before && !before.has(el.dataset.nodeId))
    )
      return
    el.classList.add(name)
    edges.push([el, name])
  }

  const displace = (el, dy) => {
    if (!dy) return
    animate(el, [{ transform: shift(dy) }, { transform: shift(0) }], {
      duration: openingMs,
      easing: settle,
      composite: 'add',
    })
  }
  for (const el of resting.keys())
    displace(el, before.get(el.dataset.nodeId) - (boxes.get(el).top - view.top))

  // Kilit alındığında açılan form ikinci bir yerleşim yapabilir. offsetTop,
  // süren dönüşümü içermez. Yalnız ek farkı mevcut hareketin üzerine ekle.
  const adjust = () => {
    if (state.stop !== clear) return
    const shifts = []
    for (const [el, top] of resting) {
      if (!el.isConnected || el.hasAttribute('data-moved')) continue
      const next = el.offsetTop
      resting.set(el, next)
      if (top !== next) shifts.push([el, top - next])
    }
    for (const [el, dy] of shifts) displace(el, dy)
  }
  let resize = observeSize(added, adjust)
  const origins = new Map()
  for (const el of added) {
    const box = boxes.get(el)
    const prev = el.previousElementSibling
    const above = boxes.get(prev)
    edge(prev, 'spec-insert-before')
    edge(el.nextElementSibling, 'spec-insert-after')
    // Aynı çizimde gelen alt alta satırlar, ilk satırın açıldığı yerden ayrılır.
    const origin = origins.has(prev)
      ? origins.get(prev) + above.top - box.top
      : resting.has(prev)
        ? before.get(prev.dataset.nodeId) - (above.top - view.top)
        : 0
    origins.set(el, origin)
    // Üst komşu akışta sabitse aralığın bir bölümünü kısa süreliğine açar.
    if (resting.has(prev) && origin === 0) {
      const lift = (box.top - above.bottom) / 2
      if (lift > 0)
        animate(
          prev,
          [
            { transform: shift(0), easing: settle },
            { transform: shift(-lift), offset: 0.32, easing: settle },
            { transform: shift(0) },
          ],
          { duration: openingMs },
        )
    }
    el.classList.add('spec-insert-current')
    animate(el, entry(origin), { duration: landingMs })
  }

  const clearEdges = () => {
    for (const [el, name] of edges) el.classList.remove(name)
    edges.length = 0
  }
  const edgeTimer = setTimeout(clearEdges, sure(motionDuration(270)))
  // Form geç açılırsa son yerleşim hareketi vurgudan uzun sürebilir.
  // Doğal bitişte onu kesme. İptal ve azaltılmış hareket hemen durdurur.
  const timer = setTimeout(() => {
    resize?.disconnect()
    resize = null
    for (const el of added) el.classList.remove('spec-insert-current')
    const running = animations.filter((animation) => animation.playState === 'running')
    if (!running.length) return clear()
    Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
      if (state.stop === clear) clear()
    })
  }, sure(highlightMs))
  function clear() {
    clearTimeout(edgeTimer)
    clearTimeout(timer)
    resize?.disconnect()
    clearEdges()
    for (const el of added) el.classList.remove('spec-insert-current')
    for (const animation of animations) animation.cancel()
    state.added = null
    state.stop = null
  }
  state.added = added
  state.stop = clear
  return added
}

// Veri, React satırı ve Chrome'un content-visibility yerleşimi aynı anda hazır
// olmayabilir. İlk görünür çizime kadar eski konumları bu eklemeyle sakla.
function waitForRows(state, ids, before) {
  const { scrollRef } = state
  const prepared = new Set()
  let root, frame, resize, timer, intersection
  let onSize = show
  function clear() {
    if (frame != null) cancelAnimationFrame(frame)
    clearTimeout(timer)
    resize?.disconnect()
    intersection?.disconnect()
    document.removeEventListener('visibilitychange', show)
    root?.removeEventListener('animationstart', onEntry)
    root?.removeEventListener('scroll', clear)
    root?.removeEventListener('wheel', clear)
    root?.removeEventListener('touchmove', clear)
    for (const el of prepared) el.classList.remove('spec-insert-pending')
    state.waiting.delete(wait)
  }
  function onEntry(event) {
    if (event.animationName !== 'spec-entry-edge' && event.animationName !== 'spec-selection-wash')
      return
    if (ids.has(event.target.closest(rowSelector)?.dataset.nodeId)) show()
  }
  function observeSize(added, adjust) {
    if (typeof ResizeObserver === 'undefined') return
    // İlk ölçümü veren gözlemciyi sürdür. Aynı çizimde aynı satırı yeni bir
    // gözlemciye tekrar kaydetmek Chrome'da ikinci bir yerleşim turu oluşturur.
    if (resize && added.length === ids.size) {
      const active = resize
      onSize = adjust
      resize = null
      return active
    }
    const observer = new ResizeObserver(adjust)
    for (const el of added) observer.observe(el)
    return observer
  }
  function show() {
    if (!state.waiting.has(wait) || !root || root !== scrollRef.current) return
    if (motionOff() || root.closest('[hidden]')) return
    const rows = root.querySelectorAll(rowSelector)
    const added = play(root, rows, ids, before, state, observeSize)
    if (!added) {
      // Klavye ve kaydırma çubuğu wheel/touchmove göndermez. Okur yer
      // değiştirdiyse önceki ekran konumlarını yeni bir ekleme gibi oynatma.
      root.addEventListener('scroll', clear, { passive: true })
      // Panel yerleşirken satırın boyu değişmeden görünür alana girmesi de mümkün.
      if (!intersection && typeof IntersectionObserver !== 'undefined') {
        intersection = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) show()
          },
          { root },
        )
        for (const el of prepared) intersection.observe(el)
      }
      return
    }
    // Bir yerleşim farkı yalnız bir kez uygulanır. Ekran dışında kalmış bir
    // satır sonradan görünerek daha yeni hareketi kesmesin. Set kayıt sırasındadır.
    for (const pending of state.waiting) {
      pending.clear()
      if (pending === wait) break
    }
  }
  function mount(byId) {
    if (byId) {
      for (const id of ids) if (!byId.has(id)) ids.delete(id)
      if (!ids.size) return clear()
    }
    if (!scrollRef.current) return
    if (root && root !== scrollRef.current) return clear()
    if (!root) {
      root = scrollRef.current
      document.addEventListener('visibilitychange', show)
      root.addEventListener('animationstart', onEntry)
      root.addEventListener('wheel', clear, { passive: true })
      root.addEventListener('touchmove', clear, { passive: true })
    }
    for (const el of prepared) {
      if (ids.has(el.dataset.nodeId) && root.contains(el)) continue
      resize?.unobserve?.(el)
      intersection?.unobserve?.(el)
      el.classList.remove('spec-insert-pending')
      prepared.delete(el)
    }
    if (prepared.size === ids.size) return
    let immediate = false
    for (const el of root.querySelectorAll(rowSelector)) {
      if (!ids.has(el.dataset.nodeId) || prepared.has(el)) continue
      prepared.add(el)
      if (el.style.contentVisibility === 'auto' && typeof ResizeObserver !== 'undefined') {
        // Yalnız yeni satırı gerçek yüksekliğiyle yerleştir. Chrome normal
        // yerleşimi bitirdiğinde, boyamadan önce topluca ölç ve hareketi başlat.
        el.classList.add('spec-insert-pending')
        resize ??= new ResizeObserver(() => onSize())
        resize.observe(el)
      } else immediate = true
      intersection?.observe(el)
    }
    if (immediate) show()
  }
  const wait = { ids, mount, clear }
  state.waiting.add(wait)
  timer = setTimeout(clear, sure(highlightMs))
  mount()
  if (!resize && state.waiting.has(wait) && typeof requestAnimationFrame === 'function')
    frame = requestAnimationFrame(show)
}

export default function useInsertionMotion(scrollRef, scope, byId, snapshotRef) {
  const local = useRef(null)
  const motion = snapshotRef || local
  useLayoutEffect(() => {
    if (!scope) return
    const state = {
      scrollRef,
      scope,
      pending: new Set(),
      waiting: new Set(),
      before: null,
      stop: null,
    }
    motion.current = state
    const cancel = () => {
      state.pending.clear()
      for (const wait of state.waiting) wait.clear()
      state.stop?.()
      state.before = null
    }
    const unsubscribe = onMotionStop(cancel)
    return () => {
      unsubscribe()
      cancel()
      motion.current = null
    }
  }, [motion, scope, scrollRef])

  useLayoutEffect(() => {
    const state = motion.current
    if (!state) return
    if (state.added?.some((el) => !scrollRef.current?.contains(el))) state.stop()
    for (const wait of state.waiting) wait.mount(byId)
    if (!state.pending.size) return
    const ids = new Set()
    for (const id of state.pending) {
      if (!byId.has(id)) continue
      state.pending.delete(id)
      ids.add(String(id))
    }
    if (ids.size && !prefersReducedMotion()) waitForRows(state, ids, state.before)
    state.before = null
  })

  return useCallback(
    (id) => {
      const state = motion.current
      if (!id || !state || state.scope !== scope || prefersReducedMotion()) return
      state.pending.add(id)
      return () => {
        state.pending.delete(id)
        for (const wait of state.waiting) {
          if (wait.ids.delete(String(id)) && !wait.ids.size) wait.clear()
        }
        if (state.added?.some((el) => el.dataset.nodeId === String(id))) state.stop()
      }
    },
    [motion, scope],
  )
}
