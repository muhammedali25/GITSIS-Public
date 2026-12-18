// ============================================================================
//  collectionsStatus.js — "Proje koleksiyonları (gereksinim, test, bağ ...) henüz yükleniyor mu?"
//  bilgisinin React bağlamından bağımsız, küçük bir kopyası. AppProvider her çizimde yazar
//  (`markCollectionsLoading`), aboneleri çizim bittikten sonra uyarır (`notifyCollectionsStatus`).
//  Bağlamı olmayan (ya da testte bağlamı taklit edilen) bileşenler için varsayılan `false`'tur:
//  eski davranış (koleksiyonlar hazır kabul edilir) aynen sürer.
//  Kullanım: koleksiyonların GELİŞİNİ bir veri değişikliği sanıp ikinci okuma açmamak için.
// ============================================================================
import { useSyncExternalStore } from 'react'

let loading = false
let notified = false
const subs = new Set()

const subscribe = (fn) => {
  subs.add(fn)
  return () => subs.delete(fn)
}
export const isCollectionsLoading = () => loading

/** AppProvider çizimi sırasında: değeri yazar (abonelere henüz haber vermez). */
export function markCollectionsLoading(value) {
  loading = Boolean(value)
}

/** AppProvider çizimi bittikten sonra: değer değiştiyse abonelere haber verir. */
export function notifyCollectionsStatus() {
  if (notified === loading) return
  notified = loading
  for (const fn of [...subs]) fn()
}

export function useCollectionsLoading() {
  return useSyncExternalStore(subscribe, isCollectionsLoading, isCollectionsLoading)
}
