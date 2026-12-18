// ============================================================================
//  hazardStore.js — Tehlike / risk modülü önbelleği (React dışı, eşzamanlı okunabilir; sözleşme 17 §2).
//  Etkin projenin `GET /hazard-settings` yanıtı burada tutulur: modül açık mı, etkin ayar (risk matrisi,
//  sınıflar, emniyet seviyeleri), sürüm ve izinler. Kabuk (ShellV2) proje değişince yükler; ayar / açma-kapama
//  yanıtı `applyHazardSettings` ile hemen yazılır. Okuyucular (gezinme, kayıt paneli, etki, görev kutusu)
//  ağ çağrısı YAPMAZ: yük yoksa modül "kapalı" sayılır (bugünkü görünüm).
// ============================================================================
import * as svc from '../services/hazardService.js'

const cache = new Map() // pid -> SettingsResponse
const inflight = new Map() // pid -> Promise
let activePid = null
let snapshot = { pid: null, data: null, loaded: false, error: null, epoch: 0 }
const listeners = new Set()

function emit(patch) {
  snapshot = { ...snapshot, ...patch, epoch: snapshot.epoch + 1 }
  for (const fn of listeners) fn()
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const getSnapshot = () => snapshot

/** Etkin projeyi değiştirir; önbellekte varsa hemen o veri görünür. */
export function setActiveHazardProject(pid) {
  if (pid === activePid) return
  activePid = pid || null
  const hit = pid ? cache.get(pid) : null
  emit({ pid: activePid, data: hit || null, loaded: Boolean(hit), error: null })
}

/** Ayarı sunucudan okur (tek uçuş). Hata (yetki yok vb.): modül kapalı görünür, hata saklanır. */
export function loadHazardModule(pid) {
  if (!pid) return Promise.resolve(null)
  if (inflight.has(pid)) return inflight.get(pid)
  const p = svc
    .getSettings(pid)
    .then((data) => {
      cache.set(pid, data)
      if (pid === activePid) emit({ data, loaded: true, error: null })
      return data
    })
    .catch((error) => {
      if (pid === activePid) emit({ data: cache.get(pid) || null, loaded: true, error })
      return null
    })
    .finally(() => inflight.delete(pid))
  inflight.set(pid, p)
  return p
}

/** Değiştiren uç yanıtını (SettingsResponse) önbelleğe yazar; `permissions` önceki değerden korunur. */
export function applyHazardSettings(pid, data) {
  if (!pid || !data) return
  const prev = cache.get(pid)
  const next = { ...data, permissions: data.permissions || prev?.permissions }
  cache.set(pid, next)
  if (pid === activePid) emit({ data: next, loaded: true, error: null })
}

/** Yalnız testler için. */
export function resetHazardStore() {
  cache.clear()
  inflight.clear()
  activePid = null
  snapshot = { pid: null, data: null, loaded: false, error: null, epoch: 0 }
  for (const fn of listeners) fn()
}

/** Yalnız testler için: veriyi ağsız yerleştirir. */
export function setHazardModuleForTest(data, pid = 'test') {
  activePid = pid
  cache.set(pid, data)
  emit({ pid, data, loaded: true, error: null })
}
