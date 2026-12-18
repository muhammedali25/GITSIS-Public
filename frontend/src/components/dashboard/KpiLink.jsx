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
          className="ui-focus absolute inset-0 rounded-xl hover:bg-brand-500/5"
        />
      </div>
      {explanation && (
        <div className="mt-2 text-xs text-ui-text-2">
          <button
            type="button"
            aria-expanded={explained}
            aria-controls={explanationId}
            onClick={() => setExplained((value) => !value)}
            className="ui-focus rounded text-start text-ui-accent underline underline-offset-2"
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
  satisfy: ['link-matrix', 'preset=tidm&gap=noParent'],
}
