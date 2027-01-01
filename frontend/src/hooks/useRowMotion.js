// ============================================================================
//  useRowMotion — EntityTable gövdesi için satır hareketleri (React ağacına dokunmaz):
//    yükleme   : ilk N satır yukarıdan aşağı kademeli belirir (toplam süre sınırlı)
//    yeni satır: 1-3 yeni satır kısa süre sarı yanıp söner
//    parça     : "daha fazla" / süzgeç genişlemesiyle gelen satırlar yumuşakça belirir
//    silinen   : 1-3 satır kaybolunca "hayalet" kopya yüksekliğini sıfırlayarak çöker, alttakiler kayar
//    süzgeç    : daha çok satır kaybolunca kopyalar solarak çıkar
//    sıralama  : aynı küme, farklı sıra → satırlar Motion yayıyla yeni yerlerine kayar (FLIP)
//  Pencereli listede (`enabled` false) HİÇBİRİ çalışmaz: satırlar DOM'a girip çıktığı için hareket yanıltıcı olur.
//  Hareket azaltma tercihi ya da `matchMedia` yoksa (test ortamı) hiçbir şey yapılmaz. Hareketin kendisi
//  `data-motion` özniteliğiyle yürür (stiller styles/motion-lists.css); React bu özniteliği bilmez, silmez.
//  Eski konumlar, DOM henüz güncellenmeden çizim aşamasında okunur (salt okuma; gerçek bir yan etki yok).
// ============================================================================
import { motionDuration, sure } from '../utils/motionTempo.js'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { springEasing } from '../components/common/ButtonMotion.js'
import '../styles/motion-lists.css'
import { prefersReducedMotion, subscribeMotion, themeMs } from '../utils/motion.js'

const STAGGER_ROWS = 12
const STAGGER_STEP_MS = 18
const MAX_FLIP = 80
const FLIP_MS = motionDuration(380)
const FLIP_TIMING = {
  duration: FLIP_MS,
  easing: globalThis.CSS?.supports?.('animation-timing-function', 'linear(0, 1)')
    ? springEasing(FLIP_MS, 0.07)
    : 'ease-out',
}
const MAX_GHOSTS = 24
const MAX_FADE_IN = 60
const FLASH_MS = 1500
const GHOST_MS = 300

const motionOk = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !prefersReducedMotion()

// Grouped document lists share a scroll container and have one tbody per group.
const rowElements = (body, grouped) =>
  grouped ? body.querySelectorAll('tbody > tr[data-row-id]') : body.children

function snapshot(body, grouped) {
  if (!body) return null
  const base = body.getBoundingClientRect().top
  const order = []
  const nodes = new Map()
  const tops = new Map()
  const heights = new Map()
  for (const tr of rowElements(body, grouped)) {
    const id = tr.getAttribute && tr.getAttribute('data-row-id')
    if (!id) continue
    const rect = tr.getBoundingClientRect()
    order.push(id)
    nodes.set(id, tr)
    tops.set(id, rect.top - base)
    heights.set(id, rect.height)
  }
  return { order, nodes, tops, heights }
}

function reorder(body, snap, cur, moves) {
  if (typeof body.animate !== 'function' || cur.size > 400) return
  // Finish all layout reads before starting any transforms. WAAPI releases
  // the transform at rest, so a sorted row never keeps a stacking context.
  const base = body.getBoundingClientRect().top
  const shifts = []
  for (const [id, el] of cur) {
    const from = snap.tops.get(id)
    if (from == null) continue
    const delta = from - (el.getBoundingClientRect().top - base)
    if (Math.abs(delta) < 2) continue
    shifts.push([el, delta])
    if (shifts.length === MAX_FLIP) break
  }
  const duration = themeMs('--ot-sure-satir', FLIP_MS)
  const timing =
    duration === FLIP_MS ? FLIP_TIMING : { duration, easing: 'cubic-bezier(.2,.78,.22,1)' }
  for (const [el, delta] of shifts) {
    const move = el.animate(
      [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
      timing,
    )
    moves.add(move)
    move.onfinish = move.oncancel = () => moves.delete(move)
  }
}

function cancelMoves(moves) {
  for (const move of moves) move.cancel()
  moves.clear()
}

function makeGhost(old, mode, height) {
  const g = old.cloneNode(true)
  g.removeAttribute('data-row-id')
  g.removeAttribute('tabindex')
  g.removeAttribute('draggable')
  g.style.removeProperty('height')
  for (const el of g.querySelectorAll('[id],[data-testid],[tabindex]')) {
    el.removeAttribute('id')
    el.removeAttribute('data-testid')
    el.removeAttribute('tabindex')
  }
  g.setAttribute('aria-hidden', 'true')
  g.setAttribute('inert', '')
  g.setAttribute('data-motion', mode)
  g.style.setProperty('--ml-h', `${Math.max(0, Math.round(height))}px`)
  if (mode === 'collapse') {
    for (const td of g.children) {
      const wrap = document.createElement('div')
      wrap.className = 'ml-cell'
      while (td.firstChild) wrap.appendChild(td.firstChild)
      td.appendChild(wrap)
    }
  }
  return g
}

export default function useRowMotion({ bodyRef, rows, shown, enabled, grouped = false }) {
  const st = useRef({
    sig: null,
    snap: null,
    all: new Set(),
    timers: new Set(),
    ghosts: new Set(),
    moves: new Set(),
  })
  const s = st.current
  const sig = enabled ? shown.map((r) => r.id).join('|') : ''
  // Çizim aşaması: yeni liste çizilmeden önce eski konumlar / düğümler (DOM henüz eski).
  if (enabled && s.sig && sig && sig !== s.sig && !s.snap && motionOk())
    s.snap = snapshot(bodyRef.current, grouped)

  useLayoutEffect(() => {
    if (!enabled || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const cancel = () => cancelMoves(s.moves)
    const unsubscribe = subscribeMotion(cancel)
    media?.addEventListener?.('change', cancel)
    return () => {
      unsubscribe()
      media?.removeEventListener?.('change', cancel)
      cancel()
    }
  }, [enabled, s])

  useLayoutEffect(() => {
    const snap = s.snap
    s.snap = null
    const prevSig = s.sig
    s.sig = sig
    const body = bodyRef.current
    const prevAll = s.all
    let allNow = prevAll
    if (!enabled) allNow = s.all = new Set()
    else if (sig !== prevSig || rows !== s.rows)
      allNow = s.all = new Set(rows.map((r) => String(r.id)))
    s.rows = rows
    // The snapshot includes the previous spring's current visual offset.
    // Cancel it before measuring the new destinations, even on a filter change.
    if (sig !== prevSig) cancelMoves(s.moves)
    if (!enabled || !body || sig === prevSig || !motionOk()) return
    const later = (fn, ms) => {
      const id = setTimeout(
        () => {
          s.timers.delete(id)
          fn()
        },
        sure(motionDuration(ms)),
      )
      s.timers.add(id)
    }
    const mark = (el, mode, ms, index) => {
      if (!el) return
      if (index != null) el.style.setProperty('--ml-i', String(index))
      el.setAttribute('data-motion', mode)
      later(() => {
        if (el.getAttribute('data-motion') === mode) el.removeAttribute('data-motion')
        el.style.removeProperty('--ml-i')
      }, ms)
    }
    const cur = new Map()
    for (const tr of rowElements(body, grouped)) {
      const id = tr.getAttribute && tr.getAttribute('data-row-id')
      if (id) cur.set(id, tr)
    }
    const curIds = shown.map((r) => String(r.id))
    const prevOrder = snap ? snap.order : []
    const prevSet = new Set(prevOrder)
    const curSet = new Set(curIds)
    const overlap = prevOrder.length > 0 && curIds.some((id) => prevSet.has(id))

    // Yükleme / tümden başka liste: ilk N satır kademeli belirir.
    if (!overlap) {
      curIds
        .slice(0, STAGGER_ROWS)
        .forEach((id, i) => mark(cur.get(id), 'in', STAGGER_ROWS * STAGGER_STEP_MS + 300, i))
      return
    }

    const added = curIds.filter((id) => !prevSet.has(id))
    // Never clone filtered documents or their controls into a different group.
    if (grouped) {
      reorder(body, snap, cur, s.moves)
      added.slice(0, MAX_FADE_IN).forEach((id) => mark(cur.get(id), 'in', 400))
      return
    }
    const removed = prevOrder.filter((id) => !curSet.has(id))

    if (!added.length && !removed.length) {
      reorder(body, snap, cur, s.moves)
      return
    }

    if (added.length) {
      const fresh = added.filter((id) => !prevAll.has(id))
      const rest = added.filter((id) => prevAll.has(id) || fresh.length > 3)
      if (fresh.length && fresh.length <= 3)
        // Modern'de gidilen kayıt 2,4 sn görünür (ortak-esleme.css); işaret o kadar kalır.
        fresh.forEach((id) =>
          mark(
            cur.get(id),
            'new',
            document.documentElement.dataset.palette === 'modern' ? 1600 : FLASH_MS,
          ),
        )
      rest.slice(0, MAX_FADE_IN).forEach((id) => mark(cur.get(id), 'in', 400))
    }

    if (removed.length) {
      const gone = removed.filter((id) => !allNow.has(id)).slice(0, MAX_GHOSTS)
      const mode = gone.length <= 3 ? 'collapse' : 'fade'
      for (const id of gone) {
        const old = snap.nodes.get(id)
        if (!old) continue
        let anchor = null
        for (let i = prevOrder.indexOf(id) + 1; i < prevOrder.length; i++) {
          if (cur.has(prevOrder[i])) {
            anchor = cur.get(prevOrder[i])
            break
          }
        }
        if (!anchor) anchor = body.querySelector('[data-testid="rows-more"]')
        const g = makeGhost(old, mode, snap.heights.get(id) || 0)
        body.insertBefore(g, anchor)
        s.ghosts.add(g)
        later(() => {
          g.remove()
          s.ghosts.delete(g)
        }, GHOST_MS)
      }
    }
  })

  useEffect(
    () => () => {
      for (const id of s.timers) clearTimeout(id)
      for (const g of s.ghosts) g.remove()
      s.timers.clear()
      s.ghosts.clear()
    },
    [s],
  )
}
