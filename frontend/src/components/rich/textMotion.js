import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useCallback, useLayoutEffect, useRef } from 'react'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import './text-motion.css'

// Yalnızca görünür metin için geçici işaret oluştur.
export function visibleTextBounds(field, rect) {
  const view = field.closest('[data-testid="spec-scroll"]')?.getBoundingClientRect()
  return {
    left: Math.max(0, rect.left, view?.left ?? 0),
    right: Math.min(window.innerWidth, rect.right, view?.right ?? Infinity),
    top: Math.max(0, rect.top, view?.top ?? 0),
    bottom: Math.min(window.innerHeight, rect.bottom, view?.bottom ?? Infinity),
  }
}

// A range spanning several nodes also reports entire paragraph and table
// rectangles. Measure its text runs only, leaving the editable DOM untouched.
function* textRects(target) {
  const root = target?.commonAncestorContainer
  if (!root || root.nodeType === Node.TEXT_NODE) {
    yield* target?.getClientRects?.() || []
    return
  }
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const part = doc.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!target.intersectsNode(node)) continue
    part.setStart(node, node === target.startContainer ? target.startOffset : 0)
    part.setEnd(node, node === target.endContainer ? target.endOffset : node.length)
    if (!part.collapsed) yield* part.getClientRects?.() || []
  }
}

// İç içe biçimler aynı satır için birden çok, bazen de üst üste kutu üretir.
export function textBoxes(target, bounds) {
  if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) return []
  const boxes = []
  for (const r of textRects(target)) {
    if (!r.width || !r.height || r.bottom <= bounds.top || r.top >= bounds.bottom) continue
    const left = Math.max(bounds.left, r.left)
    const right = Math.min(bounds.right, r.right)
    if (right <= left) continue
    const line = boxes.find(
      (b) =>
        Math.abs(b.top - r.top) <= 2 &&
        Math.abs(b.height - r.height) <= 4 &&
        left <= b.left + b.width + 1 &&
        right >= b.left - 1,
    )
    if (line) {
      const end = Math.max(line.left + line.width, right)
      const bottom = Math.max(line.top + line.height, r.bottom)
      line.left = Math.min(line.left, left)
      line.top = Math.min(line.top, r.top)
      line.width = end - line.left
      line.height = bottom - line.top
    } else {
      boxes.push({ left, top: r.top, width: right - left, height: r.height })
    }
  }
  return boxes
}

// Kaydırma veya yeniden akışta eski koordinatları takip etmek yerine izi kaldır.
export function watchTextPaint(field, bounds, finish) {
  const unsubscribe = subscribeMotion(finish)
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  // Yan panel açılması pencereyi yeniden boyutlandırmadan satırları bölebilir.
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          const next = field.getBoundingClientRect()
          if (next.width !== bounds.width || next.height !== bounds.height) finish()
        })
  observer?.observe(field)
  media?.addEventListener?.('change', finish)
  field.addEventListener('scroll', finish, true)
  field.addEventListener('input', finish)
  window.addEventListener('resize', finish)
  return () => {
    unsubscribe()
    observer?.disconnect()
    media?.removeEventListener?.('change', finish)
    field.removeEventListener('scroll', finish, true)
    field.removeEventListener('input', finish)
    window.removeEventListener('resize', finish)
  }
}

export function paintBox(layer, box, className) {
  const mark = document.createElement('span')
  mark.className = className
  mark.style.left = box.left + 'px'
  mark.style.top = box.top + 'px'
  mark.style.width = box.width + 'px'
  mark.style.height = box.height + 'px'
  layer.appendChild(mark)
  return mark
}

export function useFormatFlash(editor, disabled) {
  const layer = useRef(null)
  const pending = useRef(null)
  useLayoutEffect(() => () => pending.current?.(), [disabled])
  const flash = useCallback(() => {
    pending.current?.()
    const host = layer.current
    const root = editor.current
    if (
      disabled ||
      !root ||
      !host ||
      prefersReducedMotion() ||
      typeof requestAnimationFrame !== 'function'
    )
      return
    const sel = window.getSelection?.()
    if (!sel?.rangeCount || sel.isCollapsed) return
    const range = sel.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer)) return
    // Canlı Range, aynı nesne kalırken de başka sözcüklere taşınabilir.
    const { startContainer, startOffset, endContainer, endOffset } = range
    const stillSelected = () =>
      sel.rangeCount &&
      !sel.isCollapsed &&
      sel.getRangeAt(0) === range &&
      range.startContainer === startContainer &&
      range.startOffset === startOffset &&
      range.endContainer === endContainer &&
      range.endOffset === endOffset
    let timer, frame, unwatch
    const clear = () => {
      if (pending.current !== clear) return
      window.cancelAnimationFrame?.(frame)
      clearTimeout(timer)
      root.removeEventListener('input', clear)
      unwatch?.()
      host.replaceChildren()
      pending.current = null
    }
    // Araç çubuğu ve tarayıcının format* olayı aynı kareye denk gelebilir.
    pending.current = clear
    root.addEventListener('input', clear)
    frame = requestAnimationFrame(() => {
      if (
        pending.current !== clear ||
        editor.current !== root ||
        layer.current !== host ||
        prefersReducedMotion() ||
        !stillSelected() ||
        !root.contains(range.commonAncestorContainer)
      )
        return clear()
      const rect = root.getBoundingClientRect()
      const bounds = visibleTextBounds(root, rect)
      const boxes = textBoxes(range, bounds)
      if (!boxes.length) return clear()
      const origin = host.getBoundingClientRect()
      for (const box of boxes) {
        const top = Math.max(box.top, bounds.top)
        paintBox(
          host,
          {
            left: box.left - origin.left,
            top: top - origin.top,
            width: box.width,
            height: Math.min(bounds.bottom, box.top + box.height) - top,
          },
          'rte-format-flash',
        )
      }
      const stopWatching = watchTextPaint(root, rect, clear)
      const changed = () => {
        if (!stillSelected()) clear()
      }
      document.addEventListener('selectionchange', changed)
      root.addEventListener('pointerdown', clear, true)
      unwatch = () => {
        stopWatching()
        document.removeEventListener('selectionchange', changed)
        root.removeEventListener('pointerdown', clear, true)
      }
      timer = setTimeout(clear, sure(motionDuration(820)))
    })
  }, [editor, disabled])
  return { layer, flash }
}
