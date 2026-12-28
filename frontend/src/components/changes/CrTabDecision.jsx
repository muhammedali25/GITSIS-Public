// ============================================================================
//  CrTabDecision.jsx — "Karar": verilmiş kararın kaydı (karar, gerekçe, kurul, e-imza). Karar burada
//  verilmez; form talep başlığının altındadır (CrDecisionForm.jsx).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState } from '../ui/index.js'
import { IconCheckCircle } from '../common/Icons.jsx'
import { formatDateTime } from '../../utils/format.js'

const DECISION_TONE = { approved: 'ok', rejected: 'err', deferred: 'warn' }

export default function CrTabDecision({ cr }) {
  const { t } = useLang()
  const rec = cr.decisionRecord
  return (
    <div
      className="rounded-xl border border-ui-line bg-ui-surface shadow-e1"
      data-testid="cr-decision"
    >
      {rec ? (
        <section className="p-4" data-testid="cr-decision-record">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={DECISION_TONE[rec.decision] || 'neutral'}>
              {t(`cr.decision.${rec.decision}`)}
            </Badge>
            {rec.signed && (
              <Badge tone="violet" glyph="✎" data-testid="cr-decision-signed">
                {t('cr.decision.signed')}
              </Badge>
            )}
            <span className="text-xs text-ui-text-3">
              {rec.decidedByName} · {formatDateTime(rec.decidedAt)}
            </span>
          </div>
          <p className="mt-2 whitespace-pre-line text-[13px] text-ui-text">{rec.rationale}</p>
          {(rec.board || []).length > 0 && (
            <p className="mt-2 text-xs text-ui-text-2" data-testid="cr-decision-board">
              {t('cr.decision.board')}: {rec.board.map((b) => b.name).join(', ')}
            </p>
          )}
        </section>
      ) : (
        <EmptyState icon={<IconCheckCircle size={32} />} title={t('cr.decision.none')} />
      )}
    </div>
  )
}
