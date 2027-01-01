// Dışa aktarma sonucu (tamam / hata) düğmedeki işarette kısa süre kalır (ActionMark).
import { useEffect, useState } from 'react'

export default function useOutcome() {
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!result) return undefined
    const timer = setTimeout(() => setResult(null), 1600)
    return () => clearTimeout(timer)
  }, [result])
  const of = (key = '') => (result?.key === key ? result.state : 'idle')
  const mark = (state, key = '') => setResult({ key, state })
  return [of, mark]
}
