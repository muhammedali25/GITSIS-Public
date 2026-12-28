import { lazy, Suspense } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import {
  DEFAULT_DOCUMENT_CLASSES,
  useDocumentClasses,
} from '../../context/documentClassification.js'

const NewDocumentDialog = lazy(() => import('../spec/NewDocumentDialog.jsx'))

export function canImportOfficeFile(can) {
  return can('manage_documents') && can('ingest_document') && can('read') && can('write')
}

export function validOfficeFile(file) {
  return /\.(docx|xlsx)$/i.test(file?.name ?? '') && file.size > 0 && file.size <= 20 * 1024 * 1024
}

export const wordImportLabel = (en) =>
  en ? 'Import as a free-form Word document' : 'Serbest Word dokümanı olarak aktar'

export const wordExtractionHint = (en) =>
  en
    ? 'Requirement extraction splits the text into items. The document template sets the Word export layout.'
    : 'Gereksinim aktarımında metin maddelere ayrılır. Word çıktısının düzenini doküman şablonu belirler.'

export const officeHint = (en) =>
  en
    ? 'You can store and download the original Word or Excel file even when the online editor is off. When it is on, the document owner can also edit the file.'
    : 'Çevrim içi editör kapalıyken de özgün Word veya Excel dosyasını saklayabilir ve indirebilirsiniz. Editör açıksa doküman sahibi dosyayı düzenleyebilir.'

export default function OfficeImportDialog({ projectId, file, minimumLevel, onClose, onCreated }) {
  const { lang } = useLang()
  const policy = useDocumentClasses(projectId)
  const { documents, officeAvailable } = useSpecDocuments(projectId)
  const spreadsheet = /\.xlsx$/i.test(file.name)
  let classificationPolicy = policy
  if (minimumLevel != null) {
    // The copy must retain at least the classification of its source.
    const { levels, defaultLevel } = policy ?? DEFAULT_DOCUMENT_CLASSES
    const allowed = Array.isArray(levels) ? levels.filter((level) => level >= minimumLevel) : []
    classificationPolicy = {
      levels: allowed,
      defaultLevel: allowed.includes(defaultLevel) ? defaultLevel : allowed[0],
    }
  }
  return (
    <Suspense fallback={<p role="status">{lang === 'en' ? 'Opening…' : 'Açılıyor…'}</p>}>
      <NewDocumentDialog
        key={projectId}
        open
        projectId={projectId}
        classificationPolicy={classificationPolicy}
        types={[]}
        documents={documents}
        officeAvailable={officeAvailable}
        freeWordFile={spreadsheet ? undefined : file}
        freeExcelFile={spreadsheet ? file : undefined}
        onClose={onClose}
        onCreated={onCreated}
      />
    </Suspense>
  )
}
