/**
 * Tablo başlığındaki sıralama oku. Sütun sıralı değilken yalnız başlığın üstüne gelince ya da odakta
 * görünür (düğme `group` sınıfı taşır); yeri hep ayrılıdır, başlık oynamaz.
 */
export default function SortMark({ active = false, desc = false, className = '' }) {
  return (
    <svg
      aria-hidden="true"
      width="9"
      height="12"
      viewBox="0 0 9 12"
      className={`shrink-0 ${
        active
          ? ''
          : 'opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60 [@media(hover:none)]:opacity-40'
      } ${className}`}
      fill="currentColor"
    >
      {active ? (
        <path d="M4.5 3 9 9H0z" className="ml-sort-arrow" data-dir={desc ? 'desc' : 'asc'} />
      ) : (
        <>
          <path d="M4.5 0 9 5H0z" />
          <path d="M4.5 12 0 7h9z" />
        </>
      )}
    </svg>
  )
}
