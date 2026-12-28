// ============================================================================
//  SourceDocumentModal.jsx  —  Bir gereksinimin KAYNAK pasajini dokumanda acar.
//  Gereksinim detayindaki (ViewModal) "Kaynak" satirindan cagirilir: dokumani
//  Metin modunda acar ve gereksinimin turedigi araligi vurgular.
//  Dokuman meta bilgisi liste ucundan bulunur (ayri bir uc gerektirmez);
//  dokuman silinmisse kullaniciya bunu soyler.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import DocumentPreviewModal from '../common/DocumentPreviewModal.jsx'
import { listDocuments, downloadDocument } from '../../services/dataService.js'
import { ConfirmModal } from '../common/ConfirmModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { libraryFile } from '../../utils/libraryFile.js'

export default function SourceDocumentModal({ requirement, projectId, onClose }) {
  const { t } = useLang()
  const [doc, setDoc] = useState(null)
  const [missing, setMissing] = useState(false)
  // Pencere `doc` değişince dosyayı yeniden okur, bu yüzden nesne sabit kalır.
  const shown = useMemo(() => doc && libraryFile(doc, t), [doc, t])

  useEffect(() => {
    if (!requirement?.sourceDocumentId) return
    let cancelled = false
    setDoc(null)
    setMissing(false)
    listDocuments(projectId)
      .then((list) => {
        if (cancelled) return
        const found = (list || []).find((d) => d.id === requirement.sourceDocumentId)
        if (found) setDoc(found)
        else setMissing(true)
      })
      .catch(() => !cancelled && setMissing(true))
    return () => {
      cancelled = true
    }
  }, [requirement?.sourceDocumentId, projectId])

  if (!requirement?.sourceDocumentId) return null

  // Dokuman bulunamadi (arada silinmis olabilir) — sessizce kapanmak yerine bildir.
  if (missing) {
    return (
      <ConfirmModal
        open
        hideCancel
        tone="primary"
        title={t('view.sourceDeletedTitle')}
        message={t('view.sourceDeleted', { name: requirement.sourceDocumentName || '—' })}
        confirmLabel={t('common.ok')}
        onConfirm={() => onClose?.()}
        onClose={() => onClose?.()}
      />
    )
  }
  if (!shown) return null

  return (
    <DocumentPreviewModal
      open
      doc={shown}
      projectId={projectId}
      onClose={onClose}
      onDownload={(d) => downloadDocument(projectId, d.id)}
      initialMode="text"
      focusRange={{
        start: requirement.sourceStart,
        end: requirement.sourceEnd,
        label: requirement.text_id,
      }}
    />
  )
}
