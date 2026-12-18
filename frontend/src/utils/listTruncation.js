// F2-6: sunucunun sayfasız listeyi üst sınırda kestiği (X-List-Truncated) koleksiyonlar.
// AppContext yazar, ListTruncatedBanner okur. Bağlamdan ayrı küçük bir depo: bağlamı taklit eden
// testler ve bağlam dışındaki kabuk parçaları da güvenle okuyabilir.
import { useSyncExternalStore } from 'react'

export const NOT_TRUNCATED = Object.freeze({ requirements: false, testCases: false, links: false })
let state = NOT_TRUNCATED
const subs = new Set()

export function getListTruncated() {
  return state
}
export function setListTruncated(next) {
  const v = next || NOT_TRUNCATED
  if (Object.keys(NOT_TRUNCATED).every((k) => Boolean(v[k]) === Boolean(state[k]))) return
  state = v
  subs.forEach((f) => f())
}
function subscribe(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}
export function useListTruncated() {
  return useSyncExternalStore(subscribe, getListTruncated, getListTruncated)
}
