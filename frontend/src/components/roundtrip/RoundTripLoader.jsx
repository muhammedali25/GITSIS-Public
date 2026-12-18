// ============================================================================
//  RoundTripLoader.jsx — Word gidiş-dönüş panelini belgenin baseline listesiyle besler (13 §8.2):
//  dışa aktarım "güncel hal" ya da seçilen baseline'dan yapılır. Liste tek çağrıdır (`GET …/baselines`);
//  alınamazsa panel yalnız güncel halle çalışır.
// ============================================================================
import { useDocBaselines } from '../baselines/useDocBaselines.js'
import RoundTripPanel from './RoundTripPanel.jsx'

export default function RoundTripLoader({ projectId, doc, ...rest }) {
  const bl = useDocBaselines(projectId, doc?.id, { enabled: Boolean(doc?.id) })
  return <RoundTripPanel projectId={projectId} doc={doc} baselines={bl.data} {...rest} />
}
