import { useContext } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'

// Both document and table panels can also render outside a router.
// A deep link belongs only to the item named in the current address.
export function useItemAddress(rowId) {
  const location = useContext(UNSAFE_LocationContext)?.location
  if (!location || !rowId) return null
  const params = new URLSearchParams(location.search)
  return params.get('item') === rowId ? params : null
}
