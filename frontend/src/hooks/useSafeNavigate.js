// ============================================================================
//  useSafeNavigate.js — Router yokken (yalıtılmış bileşen testi) null döner; varsa gezinme işlevi.
//  Router bağlamının `navigator`ı doğrudan okunur (useNavigate Router dışında fırlatır).
// ============================================================================
import { useCallback, useContext } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'

export function useSafeNavigate() {
  const nav = useContext(UNSAFE_NavigationContext)?.navigator
  const go = useCallback((to) => nav?.push(to), [nav])
  return nav ? go : null
}
