// ============================================================================
//  hazardErrors.js — Tehlike uçlarının hata metni (sözleşme 17 §9). Ortak `errorText` kod -> çeviri
//  eşlemesini kullanır; tehlike bağlamında anlamı değişen kodlar (FOUR_EYES: sahip / değerlendiren;
//  HAZARD_CONDITIONS: engel listesi; ACCEPTANCE_ROLE: yetkili roller; INVALID_SAFETY_LEVEL: izinli liste) ayrıca ele alınır.
// ============================================================================
import { errorText } from '../../utils/errors.js'
import { unmetOf } from '../../utils/hazardUtils.js'

export function hazardErrorText(err, t, fallback = '', { roleName = (k) => k } = {}) {
  const code = err?.code
  if (code === 'FOUR_EYES') return t('hz.err.FOUR_EYES')
  if (code === 'HAZARD_CONDITIONS') {
    const unmet = unmetOf(err)
    return unmet.length
      ? `${t('hz.err.HAZARD_CONDITIONS')} ${unmet.map((k) => t(`hz.unmet.${k}`)).join('; ')}`
      : t('hz.err.HAZARD_CONDITIONS')
  }
  if (code === 'ACCEPTANCE_ROLE') {
    const roles = Array.isArray(err?.data?.roles) ? err.data.roles : []
    return roles.length
      ? `${t('hz.err.ACCEPTANCE_ROLE')} ${t('hz.accept.rolesAre', { roles: roles.map(roleName).join(', ') })}`
      : t('hz.err.ACCEPTANCE_ROLE')
  }
  if (code === 'INVALID_SAFETY_LEVEL') {
    const allowed = Array.isArray(err?.data?.allowed) ? err.data.allowed : []
    return allowed.length
      ? `${t('hz.err.INVALID_SAFETY_LEVEL')} (${allowed.join(', ')})`
      : t('hz.err.INVALID_SAFETY_LEVEL')
  }
  return errorText(err, t, fallback)
}
