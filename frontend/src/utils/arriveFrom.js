// Listeden açılan yan panel, tıklanan satırın yönünden kısaca gelir (233 ms). Yalnız Modern.
import { prefersReducedMotion } from './motion.js'

let origin = null
if (typeof document !== 'undefined')
  document.addEventListener(
    'pointerdown',
    (event) => {
      const row = event.target.closest?.('tr[data-row-id], [role="row"], [role="treeitem"], li')
      const box = row?.getBoundingClientRect()
      origin = box
        ? { x: event.clientX, y: box.top + box.height / 2, time: performance.now() }
        : null
    },
    true,
  )

const clamp = (value, low, high) => Math.max(low, Math.min(value, high))

export function arriveFromRow(panel) {
  const from = origin
  origin = null
  if (!from || performance.now() - from.time > 1500 || prefersReducedMotion()) return
  if (document.documentElement.dataset.palette !== 'modern' || !panel?.animate) return
  const box = panel.getBoundingClientRect()
  const x = clamp((from.x - box.left - box.width / 2) * 0.04, -18, 18)
  const y = clamp((from.y - box.top - box.height / 2) * 0.045, -14, 14)
  const transformOrigin = `${clamp(from.x - box.left, 0, box.width)}px ${clamp(from.y - box.top, 0, box.height)}px`
  // Panelin kendi girişi yerine oynar; ikisi birden görünmez.
  panel.style.animation = 'none'
  panel.animate(
    [
      { transformOrigin, translate: `${x}px ${y}px`, scale: '.98', opacity: 0.8 },
      { transformOrigin, translate: '0 0', scale: '1', opacity: 1 },
    ],
    { duration: 233, easing: 'cubic-bezier(.19,.8,.3,1)' },
  )
}
