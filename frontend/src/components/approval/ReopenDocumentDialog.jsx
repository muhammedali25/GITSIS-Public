// ============================================================================
//  ReopenDocumentDialog.jsx — B2-3: onaylı belgeyi yeniden açma (POST .../spec-documents/:docId/reopen).
//  Gerekçe zorunludur; imza politikası açıksa sunucu 401 SIGNATURE_REQUIRED döner ve öbür imzalı
//  işlemlerdeki ortak imza istemi açılır (utils/signedVote.js). Belgedeki bütün onaylar sıfırlanır:
//  pencere bunu tek satırda söyler. Kural ve yetki sunucudadır: yalnız belge yöneticisi (sahip, Proje
//  Yürütücüsü, Proje Teknik Yürütücüsü, Yönetici). Giriş noktaları `canReopenDocument(doc)` ile
//  (belgenin `rights` alanı) açılır; rol izni (`manage_documents`) yetmez.
// ============================================================================
import ReasonModal from '../common/ReasonModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { reopenDocument } from '../../services/documentApprovalService.js'
import { runSignedVote } from '../../utils/signedVote.js'
import { emitNotice } from '../../utils/notify.js'
import { documentApprovalErrorText } from '../../utils/errors.js'
import { isDocumentManager } from './approvalState.js'

/** Belgeyi yeniden açma girişi gösterilsin mi (belge yöneticisi; sunucunun `rights` alanı)? */
export const canReopenDocument = (doc) => isDocumentManager(doc?.rights)

export default function ReopenDocumentDialog({ open, projectId, doc, onClose, onDone }) {
  const { t } = useLang()
  if (!doc) return null
  const label = [doc.code, doc.title].filter(Boolean).join(' — ')
  return (
    <ReasonModal
      open={open}
      onClose={onClose}
      title={t('ekf.reopen.title')}
      itemLabel={label}
      warning={t('bo.reopen.warning')}
      hint={t('bo.reopen.hint')}
      placeholder={t('ekf.reopen.placeholder')}
      confirmLabel={t('ekf.reopen.confirm')}
      tone="primary"
      onConfirm={async (reason) => {
        let out
        try {
          out = await runSignedVote(
            (body) => reopenDocument(projectId, doc.id, body),
            { reason },
            {
              meaning: 'unlock',
              meaningLabel: t('ekf.reopen.signature'),
              recordLabel: label,
            },
          )
        } catch (err) {
          // K1-F3: belge artık onaylı değil (başkası yeniden açtı ya da istemcinin kilidi eskiydi):
          // kilit arayüzünde kalınmaz; pencere kapanır ve belge yeniden okunur.
          // Yetki: belge yöneticisi (sahip, Proje Yürütücüsü, Proje Teknik Yürütücüsü, Yönetici).
          if (err?.code !== 'DOCUMENT_NOT_APPROVED')
            throw new Error(documentApprovalErrorText(err, t, String(err?.message || err)), {
              cause: err,
            })
          emitNotice('toast.raw', 'info', { text: t('k1f.reopen.notApproved') })
          onClose?.()
          await onDone?.(null)
          return
        }
        emitNotice('toast.raw', 'success', {
          text: t('ekf.reopen.done', { code: doc.code || '', n: out?.itemsReset ?? 0 }),
        })
        onClose?.()
        await onDone?.(out)
      }}
    />
  )
}
