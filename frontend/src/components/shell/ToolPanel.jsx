import useWindowDismiss, { eventInside } from '../../hooks/useWindowDismiss.js'
// ============================================================================
//  ToolPanel.jsx — araç çubuğundaki ikincil işlerin TEK açılır sütunu (görev
//  tanımı 27 §6: yan yana düğme yerine alt alta, tam genişlikte). İçerik
//  kapalıyken de bağlıdır (kendi pencereleri çalışsın), yalnız gizlenir.
//  Dışarı tıklama ya da Esc kapatır. İçeriden açılan pencere varken ve gövdeye
//  taşınan menülere (role=menu) tıklanırken kapanmaz: menü öğesinin açtığı
//  pencere bu sütunun içinde çizilir, sütun gizlenirse pencere de kaybolurdu.
// ============================================================================
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '../ui/index.js'
import { IconMore } from '../common/Icons.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'

// İçerikteki düğme, grup ve sarmalayıcılar sütun genişliğine yayılır.
const STACK =
  '[&>*]:shrink-0 [&>button]:w-full [&>div]:w-full [&>span]:flex [&>span]:flex-col [&>span>button]:w-full [&>span>button]:justify-center'

export default function ToolPanel({
  label,
  children,
  testId = 'tool-panel',
  panelTestId = testId,
  panelId,
  size,
  toggleProps = {},
  open: controlled,
  onOpenChange,
}) {
  const generated = useId()
  const id = panelId || generated
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const setOpen = useCallback(
    (next) => {
      setOwn(next)
      onOpenChange?.(next)
    },
    [onOpenChange],
  )
  const root = useRef(null)
  const button = useRef(null)
  const panel = useRef(null)
  // Düğme dar ekranda satırın başına düşebilir: sütun ekranda kalır, sığmazsa kendi içinde kayar.
  useViewportPopup(open, button, panel, { gap: 6, below: true })
  useWindowDismiss(open, () => {
    if (!document.querySelector('[role="dialog"][aria-modal="true"]')) setOpen(false)
  })
  useEffect(() => {
    if (!open) return undefined
    const dialogOpen = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
    const onDown = (e) => {
      if (dialogOpen() || eventInside(e, root.current)) return
      if (e.target.closest?.('[role="menu"]')) return
      setOpen(false)
    }
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || dialogOpen()) return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen])
  return (
    <span ref={root} className="relative inline-flex">
      <Button
        ref={button}
        size={size}
        data-icon-only=""
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={open ? '!border-ui-accent !bg-ui-accent-soft !text-ui-accent-soft-fg' : ''}
        data-testid={`${testId}-toggle`}
        {...toggleProps}
      >
        {label}
        <IconMore size={14} />
      </Button>
      <div
        ref={panel}
        id={id}
        role="group"
        aria-label={label}
        data-testid={panelTestId}
        data-open={open ? 'true' : 'false'}
        className={
          open
            ? `fixed z-40 flex w-[min(18rem,calc(100vw-1rem))] flex-col items-stretch gap-2 overflow-y-auto rounded-lg border border-ui-line bg-ui-surface p-3 shadow-e2 ${STACK}`
            : 'hidden'
        }
      >
        {children}
      </div>
    </span>
  )
}
