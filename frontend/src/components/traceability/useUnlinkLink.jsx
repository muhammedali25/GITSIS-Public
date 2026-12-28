// ============================================================================
//  useUnlinkLink.jsx — Bağ koparma akışı (tek yerde): zorunlu gerekçe penceresi ve üst madde değiştiyse
//  ya da kalmadıysa bildirimi.
//    const { canUnlink, blockText, requestUnlink, dialogs, reset } = useUnlinkLink()
//  `canUnlink(link)`: sunucunun reddedeceği bağda koparma sunulmaz (gerekçe boşuna yazdırılmaz).
//  `blockText(link)`: kaldırılamayan bağın nedeni (yoksa null).
//  Pencere yalnız gerektiğinde oluşturulur; `dialogs` çağıran bileşende bir kez çizilir.
// ============================================================================
import { useCallback, useMemo, useState } from 'react'
import ReasonModal from '../common/ReasonModal.jsx'
import { emitNotice } from '../../utils/notify.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { getModel } from '../../utils/dataModelStore.js'
import { canUnlinkLink, linkEndpoints, removeBlockText } from '../../utils/linkPermissions.js'
import { windowTitle } from '../../utils/uiHeading.js'

export default function useUnlinkLink() {
  const { requirements, testCases, glossary, unlink } = useApp()
  const { t } = useLang()
  const auth = useAuthOptional()
  const endpoints = useMemo(
    () => linkEndpoints({ requirements, testCases, glossary }),
    [requirements, testCases, glossary],
  )
  const codeOf = (id) => endpoints.get(id)?.node.text_id || ''
  const canUnlink = (link) =>
    Boolean(link) && canUnlinkLink({ model: getModel(), auth, link, endpoints })
  const blockText = (link) => removeBlockText(t, link, codeOf(link?.toId))
  // Bag koparma oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [unlinkTarget, setUnlinkTarget] = useState(null)

  const requestUnlink = useCallback((link) => {
    if (link) setUnlinkTarget(link)
  }, [])
  const reset = useCallback(() => setUnlinkTarget(null), [])

  const confirmUnlink = async (reason) => {
    const child = codeOf(unlinkTarget.toId)
    const res = await unlink(unlinkTarget.id, reason)
    if (res?.treeParentMovedTo) {
      emitNotice('link.treeParentMoved', 'info', {
        code: res.treeParentMovedTo.text_id || res.treeParentMovedTo.id,
      })
    } else if (res?.treeParentRemoved) {
      emitNotice('link.treeParentRemoved', 'info', { code: child })
    }
    setUnlinkTarget(null)
  }

  const dialogs = unlinkTarget && (
    <ReasonModal
      open
      onClose={() => setUnlinkTarget(null)}
      onConfirm={confirmUnlink}
      title={windowTitle(t('link.unlinkTitle'))}
    />
  )

  return { canUnlink, blockText, requestUnlink, dialogs, reset }
}
