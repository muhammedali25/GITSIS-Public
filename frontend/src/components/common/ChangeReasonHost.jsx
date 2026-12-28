// ============================================================================
//  ChangeReasonHost.jsx — askChangeReason() için ortak gerekçe penceresi. App'te bir kez
//  bağlanır. Aynı anda gelen ikinci istek sıraya girer, ilki kapanınca sorulur.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import ReasonModal from './ReasonModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { setChangeReasonAsker } from '../../utils/changeReason.js'

export default function ChangeReasonHost() {
  const { t } = useLang()
  const [queue, setQueue] = useState([])
  const waiting = useRef([])

  useEffect(() => {
    let nextId = 0
    const update = (list) => {
      waiting.current = list
      setQueue(list)
    }
    const release = setChangeReasonAsker(
      (options) =>
        new Promise((resolve) => {
          const id = nextId++
          const finish = (reason) => {
            update(waiting.current.filter((ask) => ask.id !== id))
            resolve(reason)
          }
          update([...waiting.current, { id, options, finish }])
        }),
    )
    return () => {
      release()
      for (const ask of waiting.current) ask.finish(null)
    }
  }, [])

  const ask = queue[0]
  if (!ask) return null
  const { title, itemLabel, warning, hint, placeholder, confirmLabel, initialReason } = ask.options
  // Pencere, isteği başlatan pencerenin üstünde açılmalı; bu yüzden gövdenin sonuna çizilir.
  return createPortal(
    <ReasonModal
      key={ask.id}
      open
      tone="primary"
      title={title || t('changeReason.title')}
      itemLabel={itemLabel}
      warning={warning}
      hint={hint || t('changeReason.hint')}
      placeholder={placeholder}
      confirmLabel={confirmLabel || t('changeReason.confirm')}
      initialReason={initialReason}
      onConfirm={ask.finish}
      onClose={() => ask.finish(null)}
    />,
    document.body,
  )
}
