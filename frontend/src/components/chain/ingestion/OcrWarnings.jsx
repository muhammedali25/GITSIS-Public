import { useLang } from '../../../context/LanguageContext.jsx'

const labels = {
  lowConfidencePages: 'chain.ing.ocr.low.body',
  pagesWithoutText: 'importUx.emptyPages',
  retainedLayerPages: 'importUx.retained',
  unscoredPages: 'importUx.unscored',
}

export function warningPages(view) {
  return new Set(
    Object.keys(labels).flatMap((key) => (Array.isArray(view?.[key]) ? view[key] : [])),
  )
}

export default function OcrWarnings({ view }) {
  const { t } = useLang()
  return Object.entries(labels).map(([key, label]) => {
    const pages = view?.[key]
    if (!Array.isArray(pages) || !pages.length) return null
    return (
      <p key={key} className="mt-1 [overflow-wrap:anywhere]" data-testid={key}>
        {t(label, { pages: pages.join(', ') })}
      </p>
    )
  })
}
