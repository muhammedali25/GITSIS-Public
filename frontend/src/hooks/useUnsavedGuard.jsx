// ============================================================================
//  useUnsavedGuard.jsx — Kaydedilmemis degisiklik korumasi (FE-09).
//    const { requestClose, dialog } = useUnsavedGuard({ open, dirty, onClose })
//    <Modal persistent onClose={requestClose}> ... Iptal -> requestClose ...
//    {dialog}
//  Form kirliyse ESC / X / Iptal / arka plan "Degisiklikler kaybolacak"
//  onayi acar (window.confirm degil); kaydedince form dogrudan `onClose`
//  cagirir (korumayi atlar). Kirliyken tarayici kapatma/yenileme (beforeunload)
//  ve proje/sayfa degisimi (confirmLeave) de uyarilir.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { ConfirmModal } from '../components/common/ConfirmModal.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { useDocumentWindow } from '../context/DocumentWindow.jsx'
import { registerDirty } from '../utils/unsavedChanges.js'

export default function useUnsavedGuard({ open, dirty, onClose }) {
  const { t } = useLang()
  const { hostRef } = useDocumentWindow()
  const [confirming, setConfirming] = useState(false)
  const active = Boolean(open && dirty)

  useEffect(() => {
    if (!active) return undefined
    const unregister = registerDirty(hostRef)
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
      return ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      unregister()
    }
  }, [active, hostRef])

  useEffect(() => {
    if (!open) setConfirming(false)
  }, [open])

  // `guarded`: Modal dışarı tıklamada ikinci kez sormaz.
  const requestClose = useMemo(
    () =>
      Object.assign(
        () => {
          if (active) setConfirming(true)
          else onClose?.()
        },
        { guarded: true },
      ),
    [active, onClose],
  )

  const dialog = (
    <ConfirmModal
      open={Boolean(open && confirming)}
      title={t('unsaved.title')}
      message={t('unsaved.message')}
      confirmLabel={t('unsaved.discard')}
      cancelLabel={t('unsaved.keep')}
      onConfirm={() => {
        setConfirming(false)
        onClose?.()
      }}
      onClose={() => setConfirming(false)}
    />
  )
  return { requestClose, dialog }
}
