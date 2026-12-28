// ============================================================================
//  RoundTripLoader.jsx — Word gidiş-dönüş panelini belgenin baseline listesiyle besler (13 §8.2):
//  dışa aktarım "güncel hal" ya da seçilen baseline'dan yapılır. Liste tek çağrıdır (`GET …/baselines`);
//  alınamazsa panel yalnız güncel halle çalışır.
// ============================================================================
import { useDocBaselines } from '../baselines/useDocBaselines.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canDownloadDocument } from '../../utils/documentOwnership.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import RoundTripPanel from './RoundTripPanel.jsx'

export default function RoundTripLoader({ projectId, doc, ...rest }) {
  // The import hub also opens this panel directly, outside the export menu.
  const auth = useSafeAuth()
  const { denied } = useExportAccess()
  const canExport =
    !denied && !nativeDocumentFormat(doc) && canDownloadDocument(doc, projectId, auth, 'docx')
  const bl = useDocBaselines(projectId, doc?.id, { enabled: canExport })
  return (
    <RoundTripPanel
      projectId={projectId}
      doc={doc}
      baselines={bl.data}
      {...rest}
      canExport={canExport}
    />
  )
}
