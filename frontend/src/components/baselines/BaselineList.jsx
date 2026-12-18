import {versionNumber} from '../../utils/docRevision.js'
// ============================================================================
//  BaselineList.jsx — Belgenin baseline'ları: ad, sürüm etiketi, tarih, oluşturan, imza durumu,
//  bütünlük, "imzanız bekleniyor" rozeti ve eylemler (Karşılaştır, İmzala / imza durumu, Dışa aktar,
//  Belgeyi bu baseline'a döndür, Zincir uyumu). Güvenlik kopyaları ayrı etiketlidir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Badge, Button, Menu } from '../ui/index.js'
import { IconMore } from '../common/Icons.jsx'
import { formatDateTime } from '../../utils/format.js'
import BlExportMenu from './BlExportMenu.jsx'
import {
  SIGNATURE_STATUS_GLYPH,
  SIGNATURE_STATUS_TONE,
  pendingSignaturesOf,
  baselineSignaturesReadOnly,
} from './baselineUtils.js'
import { exportBaselineDocument } from '../../services/docBaselineService.js'

export function SignatureStatusBadge({ summary, className = '' }) {
  const { t } = useLang()
  const s = summary?.status || 'unsigned'
  return (
    <Badge
      tone={SIGNATURE_STATUS_TONE[s]}
      glyph={SIGNATURE_STATUS_GLYPH[s]}
      className={className}
      data-testid="signature-status"
      data-status={s}
      title={
        summary?.total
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
  return (
    <ul className="divide-y divide-ui-line" data-testid="baseline-list">
      {baselines.map((b) => {
        const safety = b.kind === 'safety'
        const signaturesReadOnly = baselineSignaturesReadOnly(readOnly, qdmsBaselineId, b.id)
        const mine = signaturesReadOnly ? [] : pendingSignaturesOf(b, currentUserId)
        const checked = selected.includes(b.id)
        return (
          <li
            key={b.id}
            data-testid={`baseline-row-${b.id}`}
            data-active={activeId === b.id ? 'true' : undefined}
            className={`px-3 py-2.5 ${activeId === b.id ? 'bg-ui-accent-soft/40' : ''}`}
          >
            <div className="flex items-start gap-2">
              {onToggleSelect && (
                <label className="ui-check-hit -mt-0.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSelect(b.id)}
                    aria-label={t('bl.list.select', { name: b.versionLabel && /^(GİTSİS|QDMS) • /.test(b.name) ? t('dmap.version',{label:versionNumber(b.versionLabel)}) : baselineName(b.name, t) })}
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
                    {b.versionLabel && /^(GİTSİS|QDMS) • /.test(b.name) ? t('dmap.version',{label:versionNumber(b.versionLabel)}) : baselineName(b.name, t)}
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
                  <span>{formatDateTime(b.createdAt)}</span>
                  <span>· {b.createdByName || t('common.unknown')}</span>
                  {!safety && <SignatureStatusBadge summary={b.signature} />}
                  <IntegrityBadge integrity={b.integrity} />
                  {mine.length > 0 && (
                    <Badge tone="warn" glyph="!" data-testid={`baseline-awaiting-${b.id}`}>
                      {t('bl.list.awaitingYou')}
                    </Badge>
                  )}
                </div>
                {b.reason && !compact && (
                  <p className="mt-0.5 line-clamp-2 text-xs italic text-ui-text-3">
                    {t('bl.list.reason')}: {b.reason}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-6">
              <Button
                size="sm"
                onClick={() => onCompare?.(b)}
                data-testid={`baseline-compare-${b.id}`}
              >
                {t('bl.act.compare')}
              </Button>
              {!safety && !signaturesReadOnly && (
                <Button
                  size="sm"
                  variant={mine.length ? 'primary' : 'secondary'}
                  onClick={() => onSign?.(b)}
                  data-testid={`baseline-sign-${b.id}`}
                >
                  {mine.length ? t('bl.act.sign') : t('bl.act.signStatus')}
                </Button>
              )}
              <BlExportMenu
                testId={`baseline-export-${b.id}`}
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
