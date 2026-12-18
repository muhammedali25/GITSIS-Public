// ============================================================================
//  EmptyIllustration.jsx — Boş durumlar için tek renkli çizgi çizimi (currentColor). Süs amaçlıdır:
//  aria-hidden; anlam başlık ve ipucu metinlerindedir. Hareket yok.
// ============================================================================
const PATHS = {
  // Boş kutu
  box: (
    <>
      <path d="M8 22l16-8 16 8v16l-16 8-16-8z" />
      <path d="M8 22l16 8 16-8M24 30v16" />
    </>
  ),
  // Belge
  doc: (
    <>
      <path d="M13 6h16l8 8v28H13z" />
      <path d="M29 6v8h8M18 24h14M18 30h14M18 36h8" />
    </>
  ),
  // Arama
  search: (
    <>
      <circle cx="21" cy="21" r="12" />
      <path d="M30 30l13 13M16 21h10" />
    </>
  ),
}

export const ILLUSTRATIONS = Object.freeze(Object.keys(PATHS))

export default function EmptyIllustration({ name = 'box', size = 44, className = '' }) {
  const body = PATHS[name] || PATHS.box
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-testid="empty-illustration"
      className={className}
    >
      {body}
    </svg>
  )
}
