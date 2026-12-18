// ============================================================================
//  ItemApprovalVia.jsx — maddenin onay yolu (07-belge-onayi §5.2): madde başı oy, davet ve onaya
//  gönderme kapandı. Belgedeki madde belgesinin onay turuyla onaylanır (salt okunur satır + belge
//  onayını açan bağlantı); belgesiz madde onaya gidemez (belgeye yerleştirme bağlantısı).
//  Veri: GET /approvals/matrix → documentRound, approvalVia. Kayıt paneli (ApprovalSection) ve
//  kayıt penceresi (ApprovalPanel) aynı bileşeni kullanır.
// ============================================================================
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { IconArrowRight } from '../common/Icons.jsx'

/** Madde bir belgede mi (onayı belgeden mi yürür)? */
export const isDocumentItem = (matrix) =>
  matrix?.approvalVia === 'document' || Boolean(matrix?.documentRound) || Boolean(matrix?.document)

/** Belge onayı paneli açık belge sayfası (`approval=1`). */
export const documentApprovalPath = (projectId, documentId) =>
  `${specDocumentPath(projectId, documentId)}&approval=1`

/** Belgesiz gereksinim: belge zincirindeki "Belgesiz maddeler" bölümünde seçili açılır. */
export const placeItemPath = (projectId, itemId) =>
  `${projectPath(projectId, 'spec-documents')}?unfiled=${encodeURIComponent(itemId)}`

function roundText(round, t) {
  const code = round.code || ''
  if (round.roundNo == null || round.status === 'withdrawn')
    return t('bo.item.inDocument', { code })
  if (round.status === 'completed') return t('bo.item.inApproved', { code, n: round.roundNo })
  return t('bo.item.inRound', {
    code,
    n: round.roundNo,
    approved: round.approved ?? 0,
    total: round.total ?? 0,
  })
}

const LINK =
  'ui-focus inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2'

export default function ItemApprovalVia({ matrix, entityType, entityId }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const navigate = useSafeNavigate()
  const go = (href) => (e) => {
    if (!navigate) return
    e.preventDefault()
    navigate(href)
  }

  if (isDocumentItem(matrix)) {
    const round = matrix?.documentRound || null
    const documentId = round?.documentId || matrix?.document?.id || null
    const href = projectId && documentId ? documentApprovalPath(projectId, documentId) : null
    return (
      <div className="space-y-2" data-testid="ap-via-document">
        <p className="text-[13px] font-semibold text-ui-text" data-testid="ap-via-text">
          {round
            ? roundText(round, t)
            : matrix?.document?.code
              ? t('bo.item.inDocument', { code: matrix.document.code })
              : t('bo.item.inHidden')}
        </p>
        {round && round.roundNo == null && (
          <p className="text-[13px] text-ui-text-2" data-testid="ap-via-not-sent">
            {t('bo.item.notSent')}
          </p>
        )}
        {round?.status === 'withdrawn' && (
          <p className="text-[13px] text-ui-text-2" data-testid="ap-via-withdrawn">
            {t('bo.item.roundWithdrawn', { n: round.roundNo })}
          </p>
        )}
        {href && (
          <a
            href={href}
            onClick={go(href)}
            className={LINK}
            data-testid="ap-open-document-approval"
          >
            <IconArrowRight size={14} />
            {t('bo.item.openApproval')}
          </a>
        )}
      </div>
    )
  }

  // Belgesiz madde: yerleştirme yeri yalnız gereksinim için vardır (belge zinciri, "Belgesiz maddeler").
  const placeHref =
    projectId && entityId && entityType === 'requirement'
      ? placeItemPath(projectId, entityId)
      : null
  return (
    <div className="space-y-2" data-testid="ap-via-none">
      <p className="text-[13px] text-ui-text-2" data-testid="ap-via-text">
        {t('bo.item.loose')}
      </p>
      {placeHref && (
        <a href={placeHref} onClick={go(placeHref)} className={LINK} data-testid="ap-place">
          <IconArrowRight size={14} />
          {t('bo.item.place')}
        </a>
      )}
    </div>
  )
}
