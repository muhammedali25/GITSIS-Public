import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canExportStructured } from '../../utils/documentOwnership.js'
import { versionNumber } from '../../utils/docRevision.js'
// ============================================================================
//  BaselineList.jsx — Belgenin baseline'ları: ad, sürüm etiketi, tarih, oluşturan ya da yayımlayan,
//  onay ve imza durumu, bütünlük, "imzanız bekleniyor" rozeti ve eylemler (Karşılaştır, İmzala / imza durumu, Dışa aktar,
//  Belgeyi bu baseline'a döndür, Zincir uyumu). Güvenlik kopyaları ayrı etiketlidir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { Badge, Button, Menu } from '../ui/index.js'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import { IconMore } from '../common/Icons.jsx'
import { formatDateTime } from '../../utils/format.js'
import { fixedReason } from '../../utils/serverText.js'
import BlExportMenu from './BlExportMenu.jsx'
import {
  SIGNATURE_STATUS_GLYPH,
  SIGNATURE_STATUS_TONE,
  approvalText,
  pendingSignaturesOf,
  baselineSignaturesReadOnly,
} from './baselineUtils.js'
import { exportBaselineDocument } from '../../services/docBaselineService.js'
import { useBaselineExportDocument } from './useBaselineExportDocument.js'

/** Süreçte onaylanan sürümde imzacı yoksa eksik imza değil, onay yazar. */
export function SignatureStatusBadge({ summary, approval = null, className = '' }) {
  const { t } = useLang()
  const approved = Boolean(approval) && !summary?.total
  const s = approved ? 'approved' : summary?.status || 'unsigned'
  return (
    <Badge
      tone={SIGNATURE_STATUS_TONE[s]}
      glyph={SIGNATURE_STATUS_GLYPH[s]}
      className={className}
      data-testid="signature-status"
      data-status={s}
      title={
        approved
          ? approvalText(approval, t)
          : summary?.total
            ? t('bl.sig.progress', { n: summary.signed, m: summary.total })
            : t('bl.sig.noSignatories')
      }
    >
      {t(`bl.sig.status.${s}`)}
      {summary?.total ? ` ${summary.signed}/${summary.total}` : ''}
    </Badge>
  )
}

export function IntegrityBadge({ integrity }) {
  const { t } = useLang()
  if (integrity?.ok === true)
    return (
      <Badge tone="ok" glyph="✓" data-testid="integrity-ok">
        {t('bl.integrity.ok')}
      </Badge>
    )
  if (integrity?.ok === false)
    return (
      <Badge tone="err" glyph="✕" data-testid="integrity-bad">
        {t('bl.integrity.bad')}
      </Badge>
    )
  return null
}

export default function BaselineList({
  projectId,
  docId,
  doc,
  lookupDocument = false,
  baselines,
  currentUserId,
  isLead,
  selected = [],
  onToggleSelect,
  onCompare,
  onSign,
  onRestore,
  onConsistency,
  onOpen,
  onError,
  activeId = null,
  compact = false,
  readOnly = false,
  qdmsBaselineId,
}) {
  const { t, lang } = useLang()
  const { denied } = useExportAccess()
  const auth = useSafeAuth()
  const currentDoc = useBaselineExportDocument({
    projectId,
    docId,
    doc,
    currentUserId,
    lookupDocument,
    onError,
  })
  const missingDoc = !projectId || !docId || ((lookupDocument || doc !== undefined) && !currentDoc)
  const liveFormat = nativeDocumentFormat(currentDoc)
  const canExport = currentDoc && canExportStructured(currentDoc, projectId, auth)
  // Even for a snapshot the download belongs to the current document owner.
  const ownerDenied = currentUserId && currentDoc?.ownerId !== currentUserId
  return (
    <ul className="divide-y divide-ui-line" data-testid="baseline-list">
      {baselines.map((b) => {
        const safety = b.kind === 'safety'
        // A baseline may include descendants. Only use the selected document's file.
        const frozen = b.documents?.find((row) => row.id === docId)
        const nativeFormat = frozen
          ? nativeDocumentFormat(frozen)
          : ((!b.documentId || b.documentId === docId) && nativeDocumentFormat(b)) || liveFormat
        const signaturesReadOnly = baselineSignaturesReadOnly(readOnly, qdmsBaselineId, b.id)
        const mine = signaturesReadOnly ? [] : pendingSignaturesOf(b, currentUserId)
        const checked = selected.includes(b.id)
        // Sunucu bu adları görme hakkı olmayana göndermez, o zaman yalnız tarih kalır.
        const publisher = b.approval?.publishedBy
        const person = publisher
          ? t('bl.approval.published', { name: publisher })
          : !b.approval && b.createdByName
        return (
          <li
            key={b.id}
            data-testid={`baseline-row-${b.id}`}
            data-active={activeId === b.id ? 'true' : undefined}
            className={`px-4 pb-2 pt-3 ${activeId === b.id ? 'bg-ui-accent-soft/40' : ''}`}
          >
            <div className="flex items-start gap-2">
              {onToggleSelect && (
                <label className="ui-check-hit -ml-1 -mt-0.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSelect(b.id)}
                    aria-label={t('bl.list.select', {
                      name:
                        b.versionLabel && /^(GİTSİS|QDMS) • /.test(b.name)
                          ? t('dmap.version', { label: versionNumber(b.versionLabel) })
                          : baselineName(b.name, t),
                    })}
                    data-testid={`baseline-select-${b.id}`}
                  />
                </label>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpen?.(b)}
                    className="ui-focus max-w-full truncate rounded text-left text-[13px] font-semibold text-ui-text hover:underline"
                    data-testid={`baseline-open-${b.id}`}
                  >
                    {b.versionLabel && /^(GİTSİS|QDMS) • /.test(b.name)
                      ? t('dmap.version', { label: versionNumber(b.versionLabel) })
                      : baselineName(b.name, t)}
                  </button>
                  {b.versionLabel && !/^(GİTSİS|QDMS) • /.test(b.name) && (
                    <span
                      className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
                      data-testid={`baseline-label-${b.id}`}
                    >
                      {versionNumber(b.versionLabel)}
                    </span>
                  )}
                  {safety && (
                    <Badge tone="neutral" data-testid="baseline-safety-badge">
                      {t('bl.kind.safety')}
                    </Badge>
                  )}
                  {(b.documentIds?.length || 0) > 1 && (
                    <Badge tone="info">{t('bl.list.docs', { n: b.documentIds.length })}</Badge>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ui-text-3">
                  <span>
                    {formatDateTime(b.createdAt)}
                    {person && ` · ${person}`}
                  </span>
                  {!safety && <SignatureStatusBadge summary={b.signature} approval={b.approval} />}
                  {/* Sağlam kayıt ayrıntıda yazar, listede yalnız bozulan göze çarpar. */}
                  {b.integrity?.ok === false && <IntegrityBadge integrity={b.integrity} />}
                  {mine.length > 0 && (
                    <Badge tone="warn" glyph="!" data-testid={`baseline-awaiting-${b.id}`}>
                      {t('bl.list.awaitingYou')}
                    </Badge>
                  )}
                </div>
                {b.reason && !compact && (
                  <p className="mt-0.5 min-w-0 text-xs text-ui-text-3 [overflow-wrap:anywhere]">
                    {t('bl.list.reason')}: {fixedReason(b.reason, t)}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 pl-[1.1875rem]">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onCompare?.(b)}
                data-testid={`baseline-compare-${b.id}`}
              >
                {t('bl.act.compare')}
              </Button>
              {!safety && !signaturesReadOnly && (
                <Button
                  size="sm"
                  variant={mine.length ? 'soft' : 'ghost'}
                  onClick={() => onSign?.(b)}
                  data-testid={`baseline-sign-${b.id}`}
                >
                  {mine.length ? t('bl.act.sign') : t('bl.act.signStatus')}
                </Button>
              )}
              {(nativeFormat || canExport || (lookupDocument && missingDoc)) && (
                <BlExportMenu
                  testId={`baseline-export-${b.id}`}
                  quiet
                  nativeFormat={nativeFormat}
                  disabled={missingDoc || (Boolean(nativeFormat) && (denied || ownerDenied))}
                  onExport={(format) =>
                    exportBaselineDocument(projectId, {
                      baselineId: b.id,
                      documentId: docId,
                      format,
                      lang,
                    })
                  }
                  onError={onError}
                />
              )}
              <Menu
                label={t('bl.act.more')}
                items={[
                  {
                    key: 'consistency',
                    label: t('bl.act.consistency'),
                    onSelect: () => onConsistency?.(b),
                  },
                  {
                    key: 'restore',
                    glyph: 'toBaseline',
                    label: t('bl.act.restore'),
                    onSelect: () => onRestore?.(b),
                    hidden: readOnly || !isLead,
                  },
                ]}
                trigger={<IconMore size={15} />}
                buttonProps={{ 'data-testid': `baseline-more-${b.id}` }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
