// ============================================================================
//  useWindowedRows — tablo govdesi icin bagimliliksiz pencereleme.
//  Yalnizca `enabled` iken (satir sayisi esigi asinca) calisir; kapaliyken hicbir
//  dinleyici/olcum yoktur. Satir yuksekligi: yogunluk tahmini -> olculen deger
//  (her cizimden sonra gorunen satirlar olculur, olculmeyenler ortalamayla tahmin
//  edilir). Kaydirma: tablonun en yakin kaydirilabilir atasi (ya da pencere),
//  rAF ile sinirlanir. Yazdirmada (beforeprint) pencere kapanir, tum satirlar cizilir.
// ============================================================================
import { flushSync } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  buildOffsets,
  findScrollParent,
  pinRange,
  rangeFor,
  scrollTargetFor,
  WINDOW_OVERSCAN,
  DEFAULT_ESTIMATE,
} from '../utils/windowing.js'

const SAME = (a, b) => a.start === b.start && a.end === b.end

export function useWindowedRows({
  enabled,
  rows,
  estimate = DEFAULT_ESTIMATE,
  wrapperRef,
  bodyRef,
  scrollY = false,
  overscan = WINDOW_OVERSCAN,
}) {
  const count = rows.length
  const [printing, setPrinting] = useState(false)
  const on = enabled && !printing
  const heights = useRef(new Map()) // String(id) -> olculen yukseklik
  const sum = useRef({ total: 0, n: 0 })
  const [hv, setHv] = useState(0)
  const scrollerRef = useRef(null)
  const [range, setRange] = useState(() => ({ start: 0, end: Math.min(count, 40) }))
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const avg = sum.current.n ? sum.current.total / sum.current.n : estimate
  const offsets = useMemo(
    () =>
      on
        ? buildOffsets(count, (i) => heights.current.get(String(rows[i]?.id)) ?? avg)
        : new Float64Array(1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [on, rows, hv, avg],
  )
  const offsetsRef = useRef(offsets)
  offsetsRef.current = offsets

  const viewport = useCallback(() => {
    const sc = scrollerRef.current
    const h = sc ? sc.clientHeight : 0
    return h || window.innerHeight || 800
  }, [])

  const compute = useCallback(() => {
    const body = bodyRef.current
    if (!body) return
    const sc = scrollerRef.current
    const scTop = sc ? sc.getBoundingClientRect().top : 0
    const top = scTop - body.getBoundingClientRect().top
    const bottom = top + viewport()
    let next = rangeFor(offsetsRef.current, top, bottom, overscan)
    const act = document.activeElement
    const tr = act && body.contains(act) ? act.closest('tr[data-row-id]') : null
    if (tr) {
      const id = tr.getAttribute('data-row-id')
      const idx = rowsRef.current.findIndex((r) => String(r.id) === id)
      next = pinRange(next, idx)
    }
    setRange((p) => (SAME(p, next) ? p : next))
  }, [bodyRef, overscan, viewport])
  const computeRef = useRef(compute)
  computeRef.current = compute

  // Kaydirma ebeveyni + dinleyiciler.
  useEffect(() => {
    if (!on) return undefined
    const wrap = wrapperRef.current
    const sc = wrap ? findScrollParent(scrollY ? wrap : wrap.parentElement) : null
    scrollerRef.current = sc
    const target = sc || window
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        computeRef.current()
      })
    }
    target.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    computeRef.current()
    return () => {
      target.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [on, scrollY, wrapperRef])

  // Liste degisince (sayfa/filtre) aralik yeniden hesaplanir.
  useLayoutEffect(() => {
    if (on) computeRef.current()
  }, [on, rows, hv])

  // Yazdirma: tum satirlar.
  useEffect(() => {
    if (!enabled) return undefined
    const before = () => flushSync(() => setPrinting(true))
    const after = () => setPrinting(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [enabled])

  // Olcum: cizilen satirlarin gercek yuksekligi (genisletilmis panel dahil). Yalniz degisim olursa
  // setState: bagimlilik dizisi bilerek yok (her cizimden sonra olculur).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!on) return
    const body = bodyRef.current
    if (!body) return
    const kids = [...body.children]
    const marks = []
    for (const el of kids) {
      if (el.hasAttribute('data-row-id') || el.hasAttribute('data-win-spacer'))
        marks.push({ el, top: el.getBoundingClientRect().top })
    }
    const last = kids[kids.length - 1]
    const endY = last ? last.getBoundingClientRect().bottom : 0
    let changed = false
    for (let i = 0; i < marks.length; i += 1) {
      const m = marks[i]
      if (!m.el.hasAttribute('data-row-id')) continue
      const h = (i + 1 < marks.length ? marks[i + 1].top : endY) - m.top
      if (!(h >= 1)) continue
      const id = m.el.getAttribute('data-row-id')
      const old = heights.current.get(id)
      if (old === undefined) {
        heights.current.set(id, h)
        sum.current.total += h
        sum.current.n += 1
        changed = true
      } else if (Math.abs(old - h) > 0.5) {
        heights.current.set(id, h)
        sum.current.total += h - old
        changed = true
      }
    }
    if (changed) setHv((v) => v + 1)
  })

  const scrollToIndex = useCallback(
    (index, align = 'nearest') => {
      const body = bodyRef.current
      const offs = offsetsRef.current
      if (!body || index < 0 || index >= offs.length - 1) return false
      const sc = scrollerRef.current
      const scTop = sc ? sc.getBoundingClientRect().top : 0
      const scrollPos = sc ? sc.scrollTop : window.scrollY
      const bodyAbs = body.getBoundingClientRect().top - scTop + scrollPos
      const wrap = wrapperRef.current
      const head = scrollY && wrap ? wrap.querySelector('thead') : null
      const pos = scrollTargetFor({
        rowTop: bodyAbs + offs[index],
        rowBottom: bodyAbs + offs[index + 1],
        scrollPos,
        viewport: viewport(),
        // Başlığın altına uzayan listede üst boşluk da örtülü alandır.
        headerH:
          (head ? head.getBoundingClientRect().height : 0) +
          (head && sc === wrap ? parseFloat(getComputedStyle(sc).paddingTop) || 0 : 0),
        align,
      })
      if (pos !== scrollPos) {
        if (sc) sc.scrollTop = pos
        else window.scrollTo(0, pos)
      }
      computeRef.current()
      return true
    },
    [bodyRef, viewport, wrapperRef, scrollY],
  )

  /** Tahmin hatasini kapatmak icin olcumler oturdukca iki kare daha konumlandirir. */
  const revealIndex = useCallback(
    (index, align = 'nearest') => {
      if (!scrollToIndex(index, align)) return
      let n = 0
      const again = () => {
        n += 1
        scrollToIndex(index, 'nearest')
        if (n < 2) requestAnimationFrame(again)
      }
      requestAnimationFrame(again)
    },
    [scrollToIndex],
  )

  const total = offsets[offsets.length - 1] || 0
  if (!on) return { windowed: false, start: 0, end: count, topPad: 0, bottomPad: 0, revealIndex }
  const start = Math.min(range.start, count)
  const end = Math.min(Math.max(range.end, start), count)
  return {
    windowed: true,
    start,
    end,
    topPad: offsets[start] || 0,
    bottomPad: Math.max(0, total - (offsets[end] ?? total)),
    revealIndex,
  }
}
