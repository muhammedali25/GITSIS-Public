// ============================================================================
//  Skeleton.jsx — İskelet satırları (yüklenirken boş ekran yerine).
// ============================================================================
import '../../styles/motion-lists.css'

export function Skeleton({ className = '' }) {
  return <span aria-hidden="true" className={`gx-skeleton block rounded ${className}`} />
}

export function SkeletonRows({ rows = 6, label = '', table = false }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label || undefined}
      className={
        table
          ? 'divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface'
          : 'space-y-2 p-3'
      }
    >
      {Array.from({ length: rows }, (_, i) =>
        table ? (
          <div key={i} className="grid grid-cols-[1fr_3fr_1fr] items-center gap-4 px-3 py-3">
            <Skeleton className="h-4" />
            <Skeleton className={i % 2 ? 'h-4 w-2/3' : 'h-4 w-5/6'} />
            <Skeleton className="h-6 rounded-md" />
          </div>
        ) : (
          <Skeleton key={i} className="h-5" />
        ),
      )}
    </div>
  )
}

export default Skeleton
