// ============================================================================
//  EnTerm.jsx — `<html lang="tr">` iken `uppercase` bir öğede İngilizce "Baseline"
//  terimi "BASELİNE" olur. Metni aynen basar, yalnız terime lang="en" verir.
// ============================================================================
export default function EnTerm({ text, term = 'Baseline' }) {
  const [head, ...rest] = String(text).split(term)
  if (!rest.length) return text
  return (
    <>
      {head}
      <span lang="en">{term}</span>
      {rest.join(term)}
    </>
  )
}
