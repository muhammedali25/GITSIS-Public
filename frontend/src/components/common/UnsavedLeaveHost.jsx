// ============================================================================
//  UnsavedLeaveHost.jsx — confirmLeave() icin onay penceresi (sayfa / proje
//  degisimi sirasinda kaydedilmemis form varsa). App'te bir kez baglanir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { ConfirmModal } from './ConfirmModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { setLeaveHandler } from '../../utils/unsavedChanges.js'

export default function UnsavedLeaveHost() {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const resolver = useRef(null)
  useEffect(
    () =>
      setLeaveHandler((resolve) => {
        resolver.current = resolve
        setOpen(true)
      }),
    [],
  )
  const finish = (v) => {
    setOpen(false)
    const r = resolver.current
    resolver.current = null
    r?.(v)
  }
  return (
    <ConfirmModal
      open={open}
      title={t('unsaved.title')}
      message={t('unsaved.leaveMessage')}
      confirmLabel={t('unsaved.discard')}
      cancelLabel={t('unsaved.keep')}
      onConfirm={() => finish(true)}
      onClose={() => finish(false)}
    />
  )
}
