// ============================================================================
//  BlLink.jsx — Baseline ekranlarındaki iç bağlantı (yönlendirici varsa <Link>, yoksa <a>).
//  Yol üreticileri: belge öğesi, eski gözden geçirme bulgusu (Çıktılar'daki eski gözden geçirmeler),
//  şüpheli bağlar sayfası, baseline sayfası.
// ============================================================================
import { Link, useInRouterContext } from 'react-router-dom'

const seg = (s) => encodeURIComponent(s)
const proj = (pid) => `/p/${seg(pid)}`

export function itemHref(pid, docId, itemId) {
  const q = new URLSearchParams()
  if (docId) q.set('doc', docId)
  if (itemId) q.set('item', itemId)
  return `${proj(pid)}/spec-document?${q.toString()}`
}
// Gözden geçirme kampanyaları sayfası kalktı (07-belge-onayi 2.3): bulgunun kaydı Çıktılar'dadır.
export const findingHref = (pid) => `${proj(pid)}/outputs`
export const suspectHref = (pid) => `${proj(pid)}/suspect`
export function baselinesHref(pid, docId, params = {}) {
  const q = new URLSearchParams()
  q.set('doc', docId)
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v)
  return `${proj(pid)}/spec-baselines?${q.toString()}`
}

export default function BlLink({ to, children, className = '', newTab = true, ...rest }) {
  const inRouter = useInRouterContext()
  const cls = `ui-focus rounded font-mono text-[12px] font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline ${className}`
  if (inRouter)
    return (
      <Link
        to={to}
        className={cls}
        {...(newTab ? { target: '_blank', rel: 'noreferrer' } : {})}
        {...rest}
      >
        {children}
      </Link>
    )
  return (
    <a
      href={to}
      className={cls}
      {...(newTab ? { target: '_blank', rel: 'noreferrer' } : {})}
      {...rest}
    >
      {children}
    </a>
  )
}
