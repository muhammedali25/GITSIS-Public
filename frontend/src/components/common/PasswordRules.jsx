// ============================================================================
//  PasswordRules.jsx — Yeni parola alanının altındaki kural listesi (16 §2): alanlar politikadan
//  (`GET /api/auth/password-policy`) okunur; politika gelmediyse bugünkü tek satırlık ipucu gösterilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import {
  CLASS_TESTS,
  isSimplePassword,
  MAX_PASSWORD_BYTES,
  policyRuleList,
} from '../../utils/passwordPolicy.js'

/** Kural, yazılan parolada karşılanıyor mu? Bilgi kuralları (geçmiş, süre) için null. */
export function ruleMet(rule, value, policy, user) {
  const s = String(value || '')
  switch (rule.key) {
    case 'minLength':
      return [...s].length >= rule.params.n
    case 'maxBytes':
      return new TextEncoder().encode(s).length <= (policy?.maxBytes || MAX_PASSWORD_BYTES)
    case 'notSimple':
      return !isSimplePassword(s, user?.username)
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
  const live = value !== undefined
  const all = policyRuleList(policy, user)
  // Uzunluk üst sınırı teknik bir kuraldır; yalnız yazılan parola onu aşınca görünür.
  const rules = all.filter((r) => r.key !== 'maxBytes' || (live && !ruleMet(r, value, policy)))
  if (!all.length)
    return <p className="mt-1 text-xs text-ui-text-3">{t('pwChange.policy', { n: fallbackMin })}</p>
  return (
    <ul
      className={`mt-1 space-y-0.5 text-xs text-ui-text-3 ${live ? 'list-none' : 'list-disc pl-4'}`}
      data-testid="password-rules"
    >
      {rules.map((r) => {
        const state = live ? ruleMet(r, value, policy, user) : null
        // Boş kutuda hiçbir kural karşılanmış ya da karşılanmamış sayılmaz; işaretin yeri korunur.
        const met = value ? state : null
        return (
          <li
            key={r.key}
            data-rule={r.key}
            data-met={met === null ? undefined : String(met)}
            className={`${state === null ? '' : 'relative pl-4'} ${met ? 'text-ui-ok' : ''}`}
          >
            {/* İkinci satıra taşan kural işaretin altına değil yazının altına iner. */}
            {state !== null && (
              <span aria-hidden="true" className="absolute left-0">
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
