// ============================================================================
//  Skeleton.jsx — İskelet satırları (yüklenirken boş ekran yerine).
// ============================================================================
export function Skeleton({ className = '' }) {
  return <span aria-hidden="true" className={`gx-skeleton block rounded ${className}`} />
}

export function SkeletonRows({ rows = 6, label = '' }) {
  return (
    <div role="status" aria-busy="true" aria-label={label || undefined} className="space-y-2 p-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-5" />
      ))}
    </div>
  )
}

export default Skeleton
