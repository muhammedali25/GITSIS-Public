export default function Logo({ size = 40, className = '' }) {
  return (
    <svg data-gitsis-logo="" viewBox="0 0 32 32" width={size} height={size} className={className}
      role="img" aria-label="GITSIS">
    <rect width="32" height="32" rx="7" fill="#164e63"/>
    <path fill="#fff" d="M8 5h11l5 5v17H8z"/>
    <path fill="#67e8f9" d="M18 5v6h6z"/>
    <path fill="#164e63" d="M11 14h10v2H11zm0 5h8v2h-8z"/>
    </svg>
  )
}
