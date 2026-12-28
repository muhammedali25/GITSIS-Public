// ============================================================================
//  GapRowActions.jsx — Eksik satırında "buradan düzelt" eylemleri (plan 3.7). Bağ HİÇBİR ZAMAN hücreye
//  yazılmaz; eylem bağı kuracak yere götürür:
//    * Türet   — alt maddesi olmayan gereksinim: belgesinde türetme (`spec-document?doc&node&derive=1`)
//    * Bağ kur — üst / alt maddesi ya da testi olmayan madde: bağ tezgâhı (`link-workbench?source=`)
//  Satırın eksikleri etkin eksik süzgeçlerinden ve görünen `gap.*` hücrelerinden bilinir.
//  `onNavigate(page, search)` verilmezse proje içi bağlantı (`/p/:pid/<page><search>`) çizilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { gapActionsOf } from './matrixModel.js'

// Her satırda yinelendiği için kutusuzdur; yazısı sütun başlığıyla aynı çizgide başlar.
const ACTION =
  'ui-focus inline-flex h-7 items-center whitespace-nowrap rounded px-2 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft'

export default function GapRowActions({
  row,
  activeGaps = [],
  context = {},
  projectId,
  onNavigate,
  code,
}) {
  const { t } = useLang()
  // `context` (belge çifti, dönüş yeri) bağ tezgâhına karşı belge, bağ tipi / yönü ve dönüşü taşır.
  const actions = gapActionsOf(row, activeGaps, context)
  if (!actions.length) return null
  const name = code || row?.cells?.['item.id'] || ''
  return (
    <div className="-ml-2 flex shrink-0" data-testid="gap-actions">
      {actions.map(({ key, target }) => {
        const label = t(key === 'derive' ? 'matrix.action.derive' : 'matrix.action.link')
        const hint = t(key === 'derive' ? 'matrix.action.deriveHint' : 'matrix.action.linkHint', {
          code: name,
        })
        if (onNavigate)
          return (
            <button
              key={key}
              type="button"
              className={ACTION}
              title={hint}
              aria-label={hint}
              data-testid={`gap-action-${key}`}
              onClick={(e) => {
                e.stopPropagation()
                onNavigate(target.page, target.search)
              }}
            >
              {label}
            </button>
          )
        return (
          <a
            key={key}
            className={ACTION}
            title={hint}
            aria-label={hint}
            data-testid={`gap-action-${key}`}
            href={`/p/${encodeURIComponent(projectId || '')}/${target.page}${target.search}`}
            onClick={(e) => e.stopPropagation()}
          >
            {label}
          </a>
        )
      })}
    </div>
  )
}
