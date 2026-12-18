// Tablo hücresi: planlanan doğrulama yöntemi çipi (etiket sunucu taksonomisinden).
import { PlannedMethodChip } from './specBadges.jsx'
import { usePlannedMethods } from './useSpecResources.js'

export function PlannedMethodCell({ method }) {
  const { labelOf } = usePlannedMethods()
  return <PlannedMethodChip method={method} label={labelOf(method)} />
}
