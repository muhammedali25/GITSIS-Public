// ============================================================================
//  readCache.js — Küçük, tekrar eden GET'ler için paylaşılan uçuş-içi + kısa ömürlü
//  önbellek (sayfa açılışında birkaç bileşen aynı listeyi aynı anda ister).
//
//  Kurallar (güvenlik ve tazelik):
//   - Proje yolları (`/projects/...`): anahtar = okuma kapsamı (AccessScopedAppProvider'ın yetki
//     kimliği) + yol + parametreler. Kapsam değişince (kullanıcı, proje erişimi, gizlilik, izin
//     matrisi) bu girdiler TAMAMEN düşer; eski kapsamın uçuştaki yanıtı yeni kapsama asla yazılmaz
//     (kapsam nesil sayacı).
//   - Kullanıcı düzeyindeki yollar (`/me/...`, `/taxonomy`): anahtar = oturumdaki kullanıcı + yol +
//     parametreler; proje kapsamı değişimi bunları düşürmez (yanıt projeye bağlı değildir), başka
//     bir kullanıcı ise asla aynı girdiyi okumaz.
//   - GET olmayan her istek (yazma) önbelleği boşaltır: kaydet → yenile her zaman taze okur.
//   - Ömür kısadır (varsayılan 2 sn); amaç yalnız açılıştaki tekrarları birleştirmektir.
//   - Her çağırana yanıtın KOPYASI verilir (bir bileşen yerinde değiştirse öteki etkilenmez).
//   - Vitest altında varsayılan KAPALIdır (bileşen testleri çağrı sayısını kendisi sayar);
//     önbelleğin kendi testleri `setReadCacheEnabled(true)` ile açar.
// ============================================================================

import { readSession } from '../services/sessionStore.js'

export const READ_CACHE_TTL_MS = 2000

const entries = new Map() // key -> { promise, at, gen }
let scopeKey = ''
let generation = 0
let scopeGeneration = 0
let enabled = !(typeof import.meta !== 'undefined' && import.meta.env?.VITEST)

function copy(value) {
  if (value === null || typeof value !== 'object') return value
  try {
    return structuredClone(value)
  } catch {
    return JSON.parse(JSON.stringify(value))
  }
}

/** Önbelleği tümüyle boşaltır (yazma, kapsam değişimi, test). */
export function clearReadCache() {
  generation += 1
  entries.clear()
}

/** Okuma kapsamını bildirir; kapsam değiştiyse önbellek boşalır. Aynı değerle çağrı etkisizdir. */
export function setReadScope(key) {
  const next = String(key ?? '')
  if (next === scopeKey) return
  scopeKey = next
  scopeGeneration += 1
  for (const [k, e] of entries) if (e.projectScoped) entries.delete(k)
}

const isProjectPath = (path) => String(path).startsWith('/projects/')
function sessionActor() {
  try {
    return readSession()?.id ?? null
  } catch {
    return null
  }
}

/** Etkin okuma kapsamı (modül önbelleklerinin anahtarına eklenir). */
export function readScopeKey() {
  return scopeKey
}

/** Yolu `match` (alt dize ya da yüklem) ile eşleşen girdileri düşürür. */
export function invalidateReads(match) {
  const test = typeof match === 'function' ? match : (path) => path.includes(String(match))
  for (const [key, e] of entries) if (test(e.path)) entries.delete(key)
}

export function setReadCacheEnabled(on) {
  enabled = Boolean(on)
  clearReadCache()
}

/**
 * `fetcher()` sonucunu `path`+`params` anahtarıyla paylaşır. `actorId` oturum kullanıcısıdır.
 * Başarısız yanıt önbellekte tutulmaz (bir sonraki çağrı yeniden dener).
 */
export function cachedRead(
  path,
  params,
  fetcher,
  { actorId = null, ttl = READ_CACHE_TTL_MS } = {},
) {
  if (!enabled || ttl <= 0) return fetcher()
  const projectScoped = isProjectPath(path)
  const key = JSON.stringify(
    projectScoped
      ? ['p', scopeKey, actorId, path, params ?? null]
      : ['u', actorId ?? sessionActor(), path, params ?? null],
  )
  const now = Date.now()
  const hit = entries.get(key)
  const current = (e) => e.gen === generation && (!e.projectScoped || e.sgen === scopeGeneration)
  if (hit && current(hit) && (hit.pending || now - hit.at < ttl)) {
    return hit.promise.then(copy)
  }
  const gen = generation
  const entry = {
    path,
    gen,
    sgen: scopeGeneration,
    projectScoped,
    at: now,
    pending: true,
    promise: null,
  }
  entry.promise = Promise.resolve()
    .then(fetcher)
    .then(
      (value) => {
        entry.pending = false
        entry.at = Date.now()
        // Bu sırada yazma ya da kapsam değişimi olduysa sonuç saklanmaz.
        if (!current(entry) && entries.get(key) === entry) entries.delete(key)
        return value
      },
      (err) => {
        if (entries.get(key) === entry) entries.delete(key)
        throw err
      },
    )
  entries.set(key, entry)
  return entry.promise.then(copy)
}
