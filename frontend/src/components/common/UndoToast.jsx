// ============================================================================
//  UndoToast.jsx  —  Silme sonrasi "Geri Al" bildirimi. Ayri bir balon cizmez:
//  ortak bildirimlere (ToastHost) yazar. Silme sunucuda ZATEN yapilmistir;
//  "Geri Al" restore ucunu cagirir. Sunucu hatasi ve atlanan (kilitli) kayit
//  sayisi ayri bildirimlerdir ve kapatilana kadar kalir. Geri alma suresi
//  useUndoableDelete'indir: `open` kapaninca bildirim de kalkar; ustunde durulurken ya da
//  odaktayken `onHold` ile bekletilir. Kalan süre de oradan gelir (`secondsLeft`) ve bildirime
//  `countdown` deposuyla iletilir; bildirim yeniden kurulmadan güncellenir.
// ============================================================================
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { hierarchyErrorKey } from '../../utils/hierarchyOps.js'
import { dismissNotice, emitNotice } from '../../utils/notify.js'

export default function UndoToast({
  open,
  count = 1,
  onUndo,
  error = null,
  errorCode = null,
  skipped = [],
  onDismiss,
  onHold,
  secondsLeft,
  total = 8,
}) {
  const { t } = useLang()
  const uid = useId()
  const latest = useRef({})
  latest.current = { open, onUndo, onDismiss, onHold }
  const skippedCount = skipped?.length || 0
  const key = hierarchyErrorKey(errorCode)
  const message = error ? (key ? t(key) : error) : null
  const [clock] = useState(() => {
    const listeners = new Set()
    return {
      listeners,
      value: undefined,
      total,
      get: () => clock.value,
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    }
  })

  useLayoutEffect(() => {
    clock.value = secondsLeft
    clock.listeners.forEach((fn) => fn())
  }, [clock, secondsLeft])

  useEffect(() => {
    if (!open) return undefined
    const id = `${uid}undo`
    emitNotice(
      'bulk.undo.deleted',
      'success',
      { count },
      {
        id,
        check: false,
        icon: 'cop',
        persistent: true,
        action: { labelKey: 'bulk.undo.btn', onClick: () => latest.current.onUndo?.() },
        onHold: (held) => latest.current.onHold?.(held),
        countdown: clock,
      },
    )
    return () => dismissNotice(id)
  }, [open, count, uid, clock])

  useEffect(() => {
    if (!skippedCount) return undefined
    const id = `${uid}skipped`
    emitNotice(
      'bulk.undo.skipped',
      'warning',
      { count: skippedCount },
      {
        id,
        persistent: true,
        // Geri alma suresi surerken bu bildirimi kapatmak geri almayi dusurmez.
        onClose: () => !latest.current.open && latest.current.onDismiss?.(),
      },
    )
    return () => dismissNotice(id)
  }, [skippedCount, uid])

  useEffect(() => {
    if (!message) return undefined
    const id = `${uid}error`
    emitNotice(
      'bulk.undo.error',
      'error',
      { msg: message },
      { id, persistent: true, onClose: () => latest.current.onDismiss?.() },
    )
    return () => dismissNotice(id)
  }, [message, uid])

  return null
}
