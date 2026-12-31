import useWindowDismiss, { eventInside } from '../../hooks/useWindowDismiss.js'
// ============================================================================
//  MapPopover.jsx — Tuvaldeki bir noktaya tutturulan küçük panel (bağ türü seçimi, bağ
//  ayrıntısı). Esc ya da dışarı tıklama kapatır; açılınca ilk etkin denetime odaklanır,
//  kapanınca odak açan öğeye döner. Yaylanarak belirir (motion-docmap.css .dm-pop).
//
//  Panel document.body'ye taşınır (portal) ve pencereye göre (fixed) konumlanır: tuvalin
//  overflow-hidden kenarı ya da mini harita onu kesmez. Çapa tuval koordinatıdır (`containerRef`
//  ile pencereye çevrilir); altta yer yoksa çapanın üstüne döner, pencere içine kenetlenir.
//  Sayfa kayınca / pencere boyutu değişince yeniden konumlanır.
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { placePopover } from './mapMath.js'

const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex="0"]'

export default function MapPopover({
  anchor,
  containerRef,
  width = 300,
  estHeight = 220,
  label,
  onClose,
  testId,
  className = 'p-3',
  children,
}) {
  const ref = useRef(null)
  const opener = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useWindowDismiss(true, () => {
    // Editable connection notes and file dialogs keep their own save/close lifecycle.
    if (
      ref.current?.querySelector(
        'textarea, input:not([type=checkbox],[type=radio]), [contenteditable=true]',
      )
    )
      return
    opener.current = null
    closeRef.current?.()
  })
  const ax = anchor?.x ?? 0
  const ay = anchor?.y ?? 0
  // Ölçü bilinmeden önce tahmini yükseklikle; çizimden sonra gerçek ölçüyle düzeltilir. (Gizli
  // başlamaz: visibility:hidden öğe odak alamazdı.)
  const compute = () => {
    const host = containerRef?.current?.getBoundingClientRect?.()
    const el = ref.current
    const size = { w: el?.offsetWidth || width, h: el?.offsetHeight || estHeight }
    const win = { w: window.innerWidth || 0, h: window.innerHeight || 0 }
    return placePopover({ x: (host?.left || 0) + ax, y: (host?.top || 0) + ay }, size, win)
  }
  const [pos, setPos] = useState(compute)
  const computeRef = useRef(compute)
  computeRef.current = compute
  const place = useCallback(() => {
    const next = computeRef.current()
    setPos((p) => (p && p.x === next.x && p.y === next.y ? p : next))
  }, [])

  // Çizimden önce konumlanır (ilk karede yanlış yerde görünmez).
  useLayoutEffect(() => {
    place()
  }, [place, ax, ay])

  useEffect(() => {
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    // İçerik yüksekliği değişirse (ör. bağ kaydedildi) yeniden yerleşir.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null
    if (ro && ref.current) ro.observe(ref.current)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [place])

  useLayoutEffect(() => {
    opener.current = document.activeElement
    const first = ref.current?.querySelector(FOCUSABLE)
    first?.focus({ preventScroll: true })
    return () => {
      const back = opener.current
      if (back && typeof back.focus === 'function' && document.contains(back))
        back.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !eventInside(e, ref.current)) closeRef.current?.()
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [])

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      data-testid={testId}
      data-dm-overlay=""
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.preventDefault()
          onClose?.()
        }
        // Panel içindeki tuşlar tuvale (ok tuşu taşıma, L, Delete) ulaşmaz.
        e.stopPropagation()
      }}
      style={{
        left: pos.x,
        top: pos.y,
        width,
        maxHeight: 'calc(100vh - 16px)',
      }}
      className={`dm-pop fixed z-40 max-w-[calc(100vw-1rem)] select-text overflow-y-auto rounded-xl border border-ui-line bg-ui-surface text-ui-text shadow-e3 ${className}`}
    >
      {children}
    </div>,
    document.body,
  )
}
