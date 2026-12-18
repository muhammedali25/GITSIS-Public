// ============================================================================
//  TargetRuleHint.jsx — Hedef/üst seçicinin altında kuralı açıklayan satır (Y-4):
//  "Bu tip yalnız şunları karşılayabilir…" + tip kuralı yüzünden listelenmeyen aday sayısı.
//  `rule`: { key, params } (utils/targetRules.js); `otherTypeCount`: 0'dan büyükse gösterilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

export default function TargetRuleHint({ rule, otherTypeCount = 0, className = '' }) {
  const { t } = useLang()
  if (!rule) return null
  return (
    <p
      data-testid="target-rule-hint"
      className={`flex items-start gap-1.5 text-[11px] leading-snug text-ui-text-3 ${className}`}
    >
      <span
        aria-hidden="true"
        className="mt-px inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-ui-field text-[9px] font-bold"
      >
        i
      </span>
      <span>
        {t(rule.key, rule.params)}
        {otherTypeCount > 0 && (
          <>
            {' '}
            <span data-testid="target-rule-other">
              {t('rule.otherTypes', { n: otherTypeCount })}
            </span>
          </>
        )}
      </span>
    </p>
  )
}
