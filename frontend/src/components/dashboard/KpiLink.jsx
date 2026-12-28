// ============================================================================
//  KpiLink.jsx — Gösterge paneli KPI kartını, eşleşen süzülmüş liste ya da matrise
//  giden bir bağlantıya çevirir. Kart olduğu gibi çizilir; üstüne kartı kaplayan
//  görünmez bir düğme konur (klavye ile erişilir, odak halkası görünür, aria-label verilir).
// ============================================================================
import { useId, useState } from 'react'

export default function KpiLink({ label, onOpen, testId, children, explanation }) {
  const explanationId = useId()
  const [explained, setExplained] = useState(false)
  return (
    <div>
      <div className="relative">
        {children}
        <button
          type="button"
          onClick={onOpen}
          aria-label={label}
          title={label}
          data-testid={testId}
          className="ui-focus absolute -inset-2 rounded-lg hover:bg-brand-500/5"
        />
      </div>
      {explanation && (
        <div className="mt-1 text-xs text-ui-text-2">
          <button
            type="button"
            aria-expanded={explained}
            aria-controls={explanationId}
            onClick={() => setExplained((value) => !value)}
            className="ui-focus relative rounded text-start text-ui-accent-soft-fg hover:underline"
          >
            {explanation.label}
          </button>
          <div id={explanationId} hidden={!explained} className="mt-2 space-y-2">
            <p>{explanation.description}</p>
            <p className="font-medium tabular-nums text-ui-text">{explanation.formula}</p>
          </div>
        </div>
      )}
    </div>
  )
}

/** KPI -> [sayfa anahtarı, adres sorgusu]. Hedef rota bulunmayan KPI bağlanmaz. */
export const KPI_TARGETS = {
  totalReq: ['spec-documents', ''],
  links: ['link-matrix', 'preset=tidm'],
  coverage: ['link-matrix', 'preset=dm&gap=noTest'],
  verified: ['link-matrix', 'preset=dm'],
  satisfy: ['link-matrix', 'preset=rgim&gap=noParent'],
}
