// ============================================================================
//  Toolbar.jsx — Araç çubuğu (role=toolbar). Çocuklar sırayla dizilir; `end`
//  alanı sağa yaslanır.
// ============================================================================
export default function Toolbar({ label, children, end = null, className = '' }) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={`flex flex-wrap items-center gap-2 ${className}`}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      {end && <div className="flex shrink-0 items-center gap-2">{end}</div>}
    </div>
  )
}
