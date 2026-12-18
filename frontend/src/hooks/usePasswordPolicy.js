// ============================================================================
//  usePasswordPolicy.js — Oturumun parola politikasını bir kez okur (`GET /api/auth/password-policy`;
//  zorunlu parola değiştirme oturumu da okuyabilir). Hata sessizdir (bugünkü sabit ipucuna düşülür);
//  asıl denetim sunucudadır.
// ============================================================================
import { useEffect, useState } from 'react'
import { getPasswordPolicy } from '../services/authService.js'

/**
 * K2-F6: politika ve okumanın başarısız olup olmadığı ({ policy, failed }). Okuma başarısızsa çağıran
 * güvenli bir yedeğe düşebilir (ör. en katı uzunluk); asıl denetim yine sunucudadır.
 */
export function usePasswordPolicyState(enabled = true) {
  const [state, setState] = useState({ policy: null, failed: false })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    getPasswordPolicy()
      .then((p) => alive && setState({ policy: p, failed: false }))
      .catch(() => alive && setState((s) => ({ ...s, failed: true })))
    return () => {
      alive = false
    }
  }, [enabled])
  return state
}

export default function usePasswordPolicy(enabled = true) {
  return usePasswordPolicyState(enabled).policy
}
