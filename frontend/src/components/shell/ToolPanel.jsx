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
  useEffect(() => {
    if (!open) return undefined
    const dialogOpen = () => Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
    const onDown = (e) => {
      if (dialogOpen() || root.current?.contains(e.target)) return
      if (e.target.closest?.('[role="menu"]')) return
      setOpen(false)
    }
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || dialogOpen()) return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, setOpen])
  return (
    <span ref={root} className="relative inline-flex">
      <Button
        ref={button}
        size={size}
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
        id={id}
        role="group"
        aria-label={label}
        data-testid={panelTestId}
        data-open={open ? 'true' : 'false'}
        // Pencere açıkken z katmanı kalkar: pencere sayfanın en üstünde çizilsin.
        className={
          open
            ? `absolute right-0 top-full z-40 mt-1.5 flex max-h-[75vh] w-72 flex-col items-stretch gap-2 overflow-y-auto rounded-lg border border-ui-line bg-ui-surface p-3 shadow-e2 [&:has([aria-modal=true])]:z-auto ${STACK}`
            : 'hidden'
        }
      >
        {children}
      </div>
    </span>
  )
}
