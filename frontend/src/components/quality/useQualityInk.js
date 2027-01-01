import { useCallback, useLayoutEffect, useRef } from 'react'
import { sure } from '../../utils/motionTempo.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { paintBox, textBoxes, visibleTextBounds, watchTextPaint } from '../rich/textMotion.js'
import './quality-motion.css'

// Beklerken yalnız görünür çizgilerin koordinatları kalır, metin veya Range saklanmaz.
export function useQualityInk(enabled = true) {
  const layer = useRef(null)
  const previous = useRef(null)
  const pending = useRef(null)
  useLayoutEffect(() => {
    if (!enabled) previous.current = null
    return () => pending.current?.()
  }, [enabled])
  const draw = useCallback((field, live, targets, reveal) => {
    pending.current?.()
    const host = layer.current
    if (
      !field ||
      !host ||
      !live.analyzed ||
      (!targets.length && !live.resolution) ||
      prefersReducedMotion() ||
      window.matchMedia?.('(forced-colors: active)')?.matches
    ) {
      previous.current = null
      reveal()
      return undefined
    }
    const bounds = field.getBoundingClientRect()
    const visible = visibleTextBounds(field, bounds)
    const origin = host.getBoundingClientRect()
    const last = previous.current
    const sameLayout =
      last?.scope === live.scope &&
      last?.width === bounds.width &&
      last.height === bounds.height &&
      last.scroll === field.scrollTop &&
      last.scrollLeft === field.scrollLeft
    const old = sameLayout ? [...last.marks] : []
    const marks = []
    const strokes = []
    const delayed = new Set()
    for (const { source, finding } of targets) {
      const { ruleId, severity, spanKey } = finding
      const boxes = textBoxes(source, visible)
        .filter((r) => r.top + r.height - 2 >= visible.top && r.top + r.height <= visible.bottom)
        .map((r) => ({
          left: r.left - bounds.left,
          top: r.top + r.height - bounds.top - 2,
          width: r.width,
          height: 2,
        }))
      if (!boxes.length) continue
      const mark = { boxes, severity, ruleId, spanKey }
      marks.push(mark)
      const i = old.findIndex((m) => m.ruleId === ruleId && m.spanKey === spanKey)
      if (i >= 0) old.splice(i, 1)
      else {
        delayed.add(source)
        strokes.push(mark)
      }
    }
    previous.current = {
      scope: live.scope,
      marks,
      width: bounds.width,
      height: bounds.height,
      scroll: field.scrollTop,
      scrollLeft: field.scrollLeft,
    }
    // Kaybolan bir sözcüğü yalnızca yeni analiz aynı kuralın azaldığını
    // doğruladıysa sil. İstek bekleme, ipucu kapatma ve hata çözüm değildir.
    const closed = new Map(live.resolution?.closed)
    for (const mark of old) {
      const count = closed.get(mark.ruleId)
      if (!count) continue
      const boxes = mark.boxes.filter(
        (box) =>
          box.top + bounds.top >= visible.top &&
          box.top + bounds.top + box.height <= visible.bottom &&
          box.left + bounds.left >= visible.left &&
          box.left + bounds.left + box.width <= visible.right,
      )
      if (!boxes.length) continue
      closed.set(mark.ruleId, count - 1)
      strokes.push({ ...mark, boxes, erase: true })
    }
    if (!strokes.length) {
      reveal()
      return undefined
    }
    const ink = []
    for (const mark of strokes) {
      for (const box of mark.boxes) {
        const stroke = paintBox(
          host,
          {
            ...box,
            left: box.left + bounds.left - origin.left,
            top: box.top + bounds.top - origin.top,
          },
          mark.erase ? 'qa-ink qa-erase' : 'qa-ink',
        )
        stroke.dataset.severity = mark.severity
        if (!mark.erase) ink.push(stroke)
      }
    }
    reveal(delayed)
    // Yeni çizgiler kalıcı uyarıya hemen devredilir. Eski çizgilerin
    // silinmesi bu devri bekletmez.
    let inkTimer, eraseTimer
    const handoff = () => {
      if (!delayed.size) return
      for (const stroke of ink) stroke.remove()
      reveal()
      delayed.clear()
    }
    const clear = () => {
      if (pending.current !== clear) return
      pending.current = null
      clearTimeout(inkTimer)
      clearTimeout(eraseTimer)
      unwatch()
      host.replaceChildren()
    }
    const finish = () => {
      if (pending.current !== clear) return
      handoff()
      clear()
    }
    const unwatch = watchTextPaint(field, bounds, finish)
    pending.current = clear
    if (strokes.some((mark) => mark.erase)) {
      if (ink.length) inkTimer = setTimeout(handoff, sure(190))
      eraseTimer = setTimeout(finish, sure(520))
    } else inkTimer = setTimeout(finish, sure(190))
    return clear
  }, [])
  return { layer, draw }
}
