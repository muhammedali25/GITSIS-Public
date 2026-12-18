// ============================================================================
//  importHandoff.js — İçe aktar merkezi (2b-3, K-1): dosya, hedef akışa sayfa geçişinde BELLEKTE
//  devredilir (File URL'ye yazılamaz). Tek seferliktir: alan akış `takeHandedFile(kind)` ile alır ve
//  kayıt silinir; 2 dakikadan eski devir yok sayılır (yenileme/geri ile eski dosya geri gelmesin).
// ============================================================================
const TTL_MS = 120000
const store = new Map()

export function handOffFile(kind, file) {
  if (file) store.set(kind, { file, at: Date.now() })
}

export function takeHandedFile(kind, now = Date.now()) {
  const e = store.get(kind)
  store.delete(kind)
  return e && now - e.at <= TTL_MS ? e.file : null
}

export const peekHandedFile = (kind) => store.has(kind)

// React StrictMode (geliştirme) `useState(() => ...)` başlatıcısını AYNI render içinde iki kez çağırır;
// ikincisi dosyayı boş bulurdu. İlk çağrının sonucu yalnız o eşzamanlı yığın bitene kadar (mikro görev)
// saklanır: aynı render'daki ikinci çağrı aynı dosyayı alır, sonraki her çağrı normal tek seferlik
// davranışı görür (testler ve gerçek geçişler birbirine karışmaz). Üretimde etkisi yoktur.
const lastTaken = new Map()
export function takeHandedFileOnce(kind, now = Date.now()) {
  if (lastTaken.has(kind)) return lastTaken.get(kind)
  const file = takeHandedFile(kind, now)
  lastTaken.set(kind, file)
  queueMicrotask(() => lastTaken.delete(kind))
  return file
}
