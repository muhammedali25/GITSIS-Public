// ============================================================================
//  EmptyState.jsx — Boş durum: ne olduğu + ilk eylem (05 §4.8).
//  `icon` verilmezse tek renkli çizgi çizimi görünür (`illustration`: 'box' | 'doc' | 'search';
//  `illustration={null}` çizimi kapatır).
// ============================================================================
import EmptyIllustration from './EmptyIllustration.jsx'

export default function EmptyState({
  title,
  hint = null,
  action = null,
  icon = null,
  illustration = 'box',
  className = '',
  titleAs: Title = 'p',
}) {
  return (
    <div
      data-testid="empty-state"
      className={`flex flex-col items-center justify-center gap-2 px-6 py-10 text-center ${className}`}
    >
      {icon ? (
        <div aria-hidden="true" className="text-ui-text-3">
          {icon}
        </div>
      ) : (
        illustration && <EmptyIllustration name={illustration} className="text-ui-text-3" />
      )}
      <Title className="text-[15px] font-semibold text-ui-text">{title}</Title>
      {hint && <p className="max-w-sm text-[13px] text-ui-text-2">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
