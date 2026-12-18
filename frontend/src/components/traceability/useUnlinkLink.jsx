// ============================================================================
//  useUnlinkLink.jsx — Bağ koparma akışı (tek yerde): zorunlu gerekçe penceresi, ağaçtaki tek üst bağ
//  (PRIMARY_LINK_REQUIRED) açıklaması ve taşıma penceresi, "üst taşındı" bildirimi.
//    const { canUnlink, requestUnlink, dialogs, reset } = useUnlinkLink()
//  `canUnlink(link)`: sunucunun reddedeceği bağda (tip izni, kilitli uç) koparma sunulmaz.
//  Pencereler yalnız gerektiğinde oluşturulur; `dialogs` çağıran bileşende bir kez çizilir.
// ============================================================================
import { useCallback, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import MoveParentModal from '../requirements/MoveParentModal.jsx'
import { emitNotice } from '../../utils/notify.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { getModel } from '../../utils/dataModelStore.js'
import { canUnlinkLink, linkEndpoints } from '../../utils/linkPermissions.js'

export default function useUnlinkLink() {
  const { requirements, testCases, glossary, unlink } = useApp()
  const { t } = useLang()
  const auth = useAuthOptional()
  const endpoints = useMemo(
    () => linkEndpoints({ requirements, testCases, glossary }),
    [requirements, testCases, glossary],
  )
  const canUnlink = (link) =>
    Boolean(link) && canUnlinkLink({ model: getModel(), auth, link, endpoints })
  // Bag koparma oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [unlinkTarget, setUnlinkTarget] = useState(null)
  // PRIMARY_LINK_REQUIRED: { child, candidates } + tasima penceresi hedefi.
  const [primaryBlock, setPrimaryBlock] = useState(null)
  const [moveTarget, setMoveTarget] = useState(null)

  const requestUnlink = useCallback((link) => {
    if (link) setUnlinkTarget(link)
  }, [])
  const reset = useCallback(() => {
    setUnlinkTarget(null)
    setPrimaryBlock(null)
    setMoveTarget(null)
  }, [])

  const confirmUnlink = async (reason) => {
    try {
      const res = await unlink(unlinkTarget.id, reason)
      if (res?.treeParentMovedTo) {
        emitNotice('link.treeParentMoved', 'info', {
          code: res.treeParentMovedTo.text_id || res.treeParentMovedTo.id,
        })
      }
    } catch (err) {
      // Bu Satisfies bagi agactaki tek ust: dugum koke inemez -> aciklayip
      // tasima penceresini sun (hata modal icinde bogulmaz).
      if (err.code === 'PRIMARY_LINK_REQUIRED') {
        const child = err.data?.details?.child
        const childId = typeof child === 'string' ? child : child?.id
        setUnlinkTarget(null)
        setPrimaryBlock({
          child:
            requirements.find((r) => r.id === childId) ||
            (typeof child === 'object' ? child : null),
          candidates: err.data?.details?.candidates || [],
        })
        return
      }
      throw err
    }
    setUnlinkTarget(null)
  }

  const dialogs = (
    <>
      {primaryBlock && (
        <Modal
          open
          onClose={() => setPrimaryBlock(null)}
          title={t('link.primaryTitle')}
          maxWidth="max-w-lg"
          footer={
            <>
              {primaryBlock.child && (
                <button
                  type="button"
                  data-testid="primary-open-move"
                  className="btn-primary"
                  onClick={() => {
                    setMoveTarget(primaryBlock.child)
                    setPrimaryBlock(null)
                  }}
                >
                  {t('link.primaryMove')}
                </button>
              )}
              <button type="button" onClick={() => setPrimaryBlock(null)} className="btn-secondary">
                {t('form.cancel')}
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-700 dark:text-slate-200" data-testid="primary-explain">
            {t('link.primaryBody', { child: primaryBlock.child?.text_id || '' })}
          </p>
        </Modal>
      )}
      {moveTarget && (
        <MoveParentModal open requirement={moveTarget} onClose={() => setMoveTarget(null)} />
      )}
      {unlinkTarget && (
        <ReasonModal
          open
          onClose={() => setUnlinkTarget(null)}
          onConfirm={confirmUnlink}
          title={t('link.unlinkTitle')}
        />
      )}
    </>
  )

  return { canUnlink, requestUnlink, dialogs, reset }
}
