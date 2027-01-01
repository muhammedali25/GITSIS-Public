// ============================================================================
//  MotionBits.jsx — onay ekranlarının küçük hareket parçaları (CrossFade, CheckDraw; ma-* sınıfları,
//  styles/motion-approval.css). Hepsi süs katmanıdır: anlam metin/simgeyle ayrıca verilir,
//  hareket azaltma açıksa sınıflar etkisizdir.
// ============================================================================
import { motionDuration, sure } from '../../utils/motionTempo.js'
import { cloneElement, isValidElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../../utils/motion.js'
import '../../styles/motion-approval.css'

/** 37: `id` değişince önceki içerik kısa süre solarak çıkar, yenisi solarak girer. */
export function CrossFade({ id, children, ms = 240, className = 'inline-flex' }) {
  const last = useRef({ id, node: children })
  const timer = useRef(null)
  const [ghost, setGhost] = useState(null)
  useLayoutEffect(() => {
    if (last.current.id !== id) {
      const old = last.current.node
      last.current = { id, node: children }
      if (!prefersReducedMotion()) {
        setGhost(old)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setGhost(null), sure(motionDuration(ms)))
      }
    } else {
      last.current = { id, node: children }
    }
  }, [id, children, ms])
  useEffect(() => () => clearTimeout(timer.current), [])
  const old =
    ghost && isValidElement(ghost) ? cloneElement(ghost, { 'data-testid': undefined }) : ghost
  return (
    <span className={`relative ${className}`}>
      {old && (
        <span aria-hidden="true" className="ma-fade-out absolute inset-0 inline-flex items-center">
          {old}
        </span>
      )}
      <span key={id} className={old ? 'ma-fade-in inline-flex' : 'inline-flex'}>
        {children}
      </span>
    </span>
  )
}

/** 39: tek çizgiyle çizilen onay işareti (mevcut gx-draw sınıfı). */
export function CheckDraw({ size = 28 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-testid="check-draw"
      className="text-ui-ok"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" className="gx-draw" style={{ '--gx-len': 22 }} />
    </svg>
  )
}
