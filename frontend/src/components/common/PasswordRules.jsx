// ============================================================================
//  PasswordRules.jsx — Yeni parola alanının altındaki kural listesi (16 §2): alanlar politikadan
//  (`GET /api/auth/password-policy`) okunur; politika gelmediyse bugünkü tek satırlık ipucu gösterilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { CLASS_TESTS, MAX_PASSWORD_BYTES, policyRuleList } from '../../utils/passwordPolicy.js'

/** Kural, yazılan parolada karşılanıyor mu? Bilgi kuralları (geçmiş, süre) için null. */
export function ruleMet(rule, value, policy) {
  const s = String(value || '')
  switch (rule.key) {
    case 'minLength':
      return [...s].length >= rule.params.n
    case 'maxBytes':
      return new TextEncoder().encode(s).length <= (policy?.maxBytes || MAX_PASSWORD_BYTES)
    case 'minClasses':
      return CLASS_TESTS.filter(([, test]) => test(s)).length >= rule.params.n
    case 'requireUppercase':
    case 'requireLowercase':
    case 'requireDigit':
    case 'requireSymbol':
      return CLASS_TESTS.find(([k]) => k === rule.key)[1](s)
    default:
      return null
  }
}

/**
 * Parola kuralları. `value` verilirse CANLI denetim listesi olur (madde 45): her kural yazıldıkça
 * işaretlenir; yoksa salt okunur kural listesi. Tüm parola formları bunu kullanır.
 */
export default function PasswordRules({ policy, user, fallbackMin, value }) {
  const { t } = useLang()
  const rules = policyRuleList(policy, user)
  const live = value !== undefined
  if (!rules.length)
    return (
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {t('pwChange.policy', { n: fallbackMin })}
      </p>
    )
  return (
    <ul
      className={`mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400 ${live ? 'list-none' : 'list-disc pl-4'}`}
      data-testid="password-rules"
    >
      {rules.map((r) => {
        const met = live ? ruleMet(r, value, policy) : null
        return (
          <li
            key={r.key}
            data-rule={r.key}
            data-met={met === null ? undefined : String(met)}
            className={met ? 'text-ui-ok' : undefined}
          >
            {met !== null && (
              <span aria-hidden="true" className="mr-1 inline-block w-3">
                {met ? '✓' : '○'}
              </span>
            )}
            {t(`s10.pw.rule.${r.key}`, r.params)}
            {met !== null && (
              <span className="sr-only">
                {' — '}
                {t(met ? 'pw.live.met' : 'pw.live.unmet')}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
