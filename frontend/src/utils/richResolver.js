// ============================================================================
//  richResolver.js — Zengin metindeki iç atıfları ve görselleri TEK toplu çağrıyla çözer
//  (14 §2.3, §13.1 adım 5). Aynı görünümdeki tüm bileşenler `request()` ile kimlik ister; kısa bir
//  pencere (varsayılan 25 ms) içindeki istekler tek `POST /rich-text/resolve` olarak birleştirilir
//  (her tür en çok 500 kimlik; fazlası ek parçalara bölünür). Sonuçlar önbelleğe alınır (N+1 yok);
//  görsel Blob'ları kimlik doğrulamalı rotadan alınır ve nesne URL'si olarak saklanır.
//  Saf modül: ağ çağrısı enjekte edilir (test), tarayıcıda varsayılan qualityService'tir.
// ============================================================================
import { resolveRich, fetchRichImage } from '../services/qualityService.js'

export const RESOLVE_CHUNK = 500
const KINDS = [
  ['items', 'itemIds'],
  ['documents', 'documentIds'],
  ['nodes', 'nodeIds'],
  ['files', 'fileIds'],
]

export function emptyRefs() {
  return { itemIds: [], documentIds: [], nodeIds: [], fileIds: [] }
}

/** Bir HTML'deki atıf kimlikleri (DOM gerektirmez; sunucunun temizlediği biçime göre). */
export function collectRefs(html) {
  const refs = {
    itemIds: new Set(),
    documentIds: new Set(),
    nodeIds: new Set(),
    fileIds: new Set(),
  }
  const s = String(html || '')
  const grab = (re, set) => {
    for (const m of s.matchAll(re)) set.add(m[1])
  }
  grab(/\bdata-item-id="([^"]+)"/g, refs.itemIds)
  grab(/\bdata-doc-id="([^"]+)"/g, refs.documentIds)
  grab(/\bdata-node-id="([^"]+)"/g, refs.nodeIds)
  grab(/\bdata-file-id="([^"]+)"/g, refs.fileIds)
  return {
    itemIds: [...refs.itemIds],
    documentIds: [...refs.documentIds],
    nodeIds: [...refs.nodeIds],
    fileIds: [...refs.fileIds],
  }
}

export const hasRefs = (r) => KINDS.some(([, k]) => r[k]?.length)

export function createResolver({
  resolve = resolveRich,
  fetchImage = fetchRichImage,
  makeUrl = (blob) => URL.createObjectURL(blob),
  windowMs = 25,
} = {}) {
  // projectId -> { items: Map, documents: Map, nodes: Map, files: Map }
  const caches = new Map()
  const pending = new Map() // `${pid}|${kind}|${id}` -> Promise
  const images = new Map() // `${pid}|${fileId}` -> Promise<string|null>
  const batches = new Map() // pid -> { ids: {itemIds:Set...}, waiters: [], timer }
  let calls = 0

  const cacheOf = (pid) => {
    if (!caches.has(pid))
      caches.set(pid, {
        items: new Map(),
        documents: new Map(),
        nodes: new Map(),
        files: new Map(),
      })
    return caches.get(pid)
  }

  async function flush(pid) {
    const b = batches.get(pid)
    batches.delete(pid)
    if (!b) return
    const cache = cacheOf(pid)
    const lists = {}
    for (const [, k] of KINDS) lists[k] = [...b.ids[k]]
    const rounds = Math.max(1, ...KINDS.map(([, k]) => Math.ceil(lists[k].length / RESOLVE_CHUNK)))
    try {
      for (let i = 0; i < rounds; i += 1) {
        const body = {}
        for (const [, k] of KINDS) {
          const part = lists[k].slice(i * RESOLVE_CHUNK, (i + 1) * RESOLVE_CHUNK)
          if (part.length) body[k] = part
        }
        if (!Object.keys(body).length) continue
        calls += 1
        const res = await resolve(pid, body)
        for (const [kind, k] of KINDS) {
          const want = body[k] || []
          const got = new Map((res?.[kind] || []).map((x) => [x.id, x]))
          for (const id of want) cache[kind].set(id, got.get(id) || { id, available: false })
        }
      }
      b.waiters.forEach((w) => w.resolve())
    } catch (err) {
      b.waiters.forEach((w) => w.reject(err))
    }
  }

  /** İstenen kimlikleri çözer; döner: önbellek görünümü { items, documents, nodes, files } (Map). */
  function request(pid, refs) {
    if (!pid || !refs || !hasRefs(refs)) return Promise.resolve(cacheOf(pid || '_'))
    const cache = cacheOf(pid)
    let batch = batches.get(pid)
    const waits = []
    const need = emptyRefs()
    for (const [kind, k] of KINDS) {
      for (const id of refs[k] || []) {
        if (cache[kind].has(id)) continue
        const key = `${pid}|${kind}|${id}`
        if (pending.has(key)) {
          waits.push(pending.get(key))
          continue
        }
        need[k].push(id)
      }
    }
    if (hasRefs(need)) {
      if (!batch) {
        batch = {
          ids: {
            itemIds: new Set(),
            documentIds: new Set(),
            nodeIds: new Set(),
            fileIds: new Set(),
          },
          waiters: [],
          timer: null,
        }
        batches.set(pid, batch)
        batch.timer = setTimeout(() => flush(pid), windowMs)
      }
      for (const [kind, k] of KINDS)
        for (const id of need[k]) {
          batch.ids[k].add(id)
          pending.set(`${pid}|${kind}|${id}`, null)
        }
      const p = new Promise((resolveP, rejectP) =>
        batch.waiters.push({ resolve: resolveP, reject: rejectP }),
      )
      p.then(
        () => clearPending(pid, need),
        () => clearPending(pid, need),
      )
      for (const [kind, k] of KINDS)
        for (const id of need[k]) pending.set(`${pid}|${kind}|${id}`, p)
      waits.push(p)
    }
    return Promise.all(waits).then(() => cache)
  }

  function clearPending(pid, need) {
    for (const [kind, k] of KINDS) for (const id of need[k]) pending.delete(`${pid}|${kind}|${id}`)
  }

  /** Görselin nesne URL'si (yetkisiz/yok = null); aynı görsel bir kez indirilir. */
  function imageUrl(pid, fileId) {
    const key = `${pid}|${fileId}`
    if (!images.has(key)) {
      images.set(
        key,
        Promise.resolve()
          .then(() => fetchImage(pid, fileId))
          .then((blob) => (blob ? makeUrl(blob) : null))
          .catch(() => null),
      )
    }
    return images.get(key)
  }

  return {
    request,
    imageUrl,
    peek: (pid) => cacheOf(pid),
    clear: () => {
      caches.clear()
      images.clear()
    },
    forget: (pid, kind, id) => cacheOf(pid)[kind]?.delete(id),
    get calls() {
      return calls
    },
  }
}

/** Uygulama genelinde paylaşılan çözücü. */
export const richResolver = createResolver()
