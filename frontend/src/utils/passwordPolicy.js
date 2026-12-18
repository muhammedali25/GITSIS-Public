// ============================================================================
//  passwordPolicy.js — Parola politikası (sunucu kuralının istemci yansıması).
//  Sunucu asıl denetimi yapar; burada yalnızca anlık geri bildirim verilir.
//    - normal kullanıcı: en az 10 karakter
//    - admin: en az 12 karakter
//    - en çok 72 UTF-8 bayt (bcrypt sınırı)
// ============================================================================
export const MIN_PASSWORD_LENGTH = 10
export const MIN_ADMIN_PASSWORD_LENGTH = 12
export const MAX_PASSWORD_BYTES = 72

export const minPasswordLength = (user) =>
  user?.roleKey === 'admin' ? MIN_ADMIN_PASSWORD_LENGTH : MIN_PASSWORD_LENGTH

/**
 * @returns {string|null} hata için i18n anahtarı, geçerliyse null
 */
export function validateNewPassword({ currentPassword, newPassword, confirm }, user) {
  if (!currentPassword) return 'pwChange.err.currentRequired'
  if (!newPassword || newPassword.length < minPasswordLength(user)) return 'pwChange.err.tooShort'
  if (new TextEncoder().encode(newPassword).length > MAX_PASSWORD_BYTES)
    return 'pwChange.err.tooLong'
  if (newPassword === currentPassword) return 'pwChange.err.same'
  if (newPassword !== confirm) return 'pwChange.err.mismatch'
  return null
}

// --- Adım 10 (16 §2): yönetici ayarlı politika (sunucu `GET /api/auth/password-policy` yanıtı) ----------------
export const CLASS_TESTS = [
  ['requireUppercase', (s) => /\p{Lu}/u.test(s)],
  ['requireLowercase', (s) => /\p{Ll}/u.test(s)],
  ['requireDigit', (s) => /\d/.test(s)],
  ['requireSymbol', (s) => /[^\p{L}\p{N}\s]/u.test(s)],
]

/**
 * Politika kuralları -> [{ key, params }] (i18n `s10.pw.rule.<key>`); alanlardan çevrilmiş cümle kurulur.
 * Politika henüz gelmediyse boş liste (çağıran bugünkü `pwChange.policy` ipucuna düşer).
 */
export function policyRuleList(policy, user) {
  if (!policy) return []
  const out = [
    {
      key: 'minLength',
      params: { n: user?.roleKey === 'admin' ? policy.adminMinLength : policy.minLength },
    },
    { key: 'maxBytes', params: { n: policy.maxBytes || MAX_PASSWORD_BYTES } },
  ]
  for (const [k] of CLASS_TESTS) if (policy[k]) out.push({ key: k, params: {} })
  if (policy.minClasses) out.push({ key: 'minClasses', params: { n: policy.minClasses } })
  if (policy.historyCount) out.push({ key: 'historyCount', params: { n: policy.historyCount } })
  if (policy.maxAgeDays) out.push({ key: 'maxAgeDays', params: { n: policy.maxAgeDays } })
  return out
}

/** İstemci ön denetimi (sunucu esastır): ihlal varsa { key, params } ('s10.pw.err.<key>'), yoksa null. */
export function policyViolation(password, policy, user) {
  if (!policy) return null
  const min = user?.roleKey === 'admin' ? policy.adminMinLength : policy.minLength
  if (password.length < min) return { key: 'minLength', params: { n: min } }
  const missing = CLASS_TESTS.filter(([k, test]) => policy[k] && !test(password)).map(([k]) => k)
  if (missing.length) return { key: 'missing', params: { list: missing } }
  if (policy.minClasses) {
    const have = CLASS_TESTS.filter(([, test]) => test(password)).length
    if (have < policy.minClasses) return { key: 'minClasses', params: { n: policy.minClasses } }
  }
  return null
}

/** Sunucu hatası (400 PASSWORD_POLICY / PASSWORD_REUSED) -> okunur metin; başka hata `err.message`. */
export function passwordErrorText(err, t, fallback = '') {
  const d = err?.data || {}
  if (err?.code === 'PASSWORD_POLICY') {
    if (d.rule === 'minLength') return t('s10.pw.err.minLength', { n: d.min })
    if (d.rule === 'minClasses') return t('s10.pw.err.minClasses', { n: d.min })
    if (d.rule === 'classes')
      return t('s10.pw.err.missing', {
        list: (d.missing || []).map((k) => t(`s10.pw.rule.${k}`)).join(', '),
      })
    return t('s10.err.PASSWORD_POLICY')
  }
  if (err?.code === 'PASSWORD_REUSED') return t('s10.pw.err.reused', { n: d.historyCount ?? '' })
  return err?.message || fallback
}
