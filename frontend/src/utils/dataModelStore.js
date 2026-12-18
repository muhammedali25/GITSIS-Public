// ============================================================================
//  dataModelStore.js — Veri modeli önbelleği (React dışı, eşzamanlı okunabilir).
//  * (projectId, version) anahtarıyla önbellek: GET /data-model/version aynıysa modeli yeniden okumaz.
//  * Aktif proje modeli `getModel()` ile eşzamanlı okunur (saf yardımcılar — targetRules, linkIndex ... —
//    hook kullanamaz). Model alınamazsa son bilinen model, yoksa yerleşik taksonomi geçerlidir.
//  * Değiştiren uç yanıtındaki `version` hemen önbelleğe yazılır (`noteMutation`), ardından model tazelenir.
//  Sözleşme 10 §8.
// ============================================================================
import { builtinModel, makeModel } from './dataModel.js'
import * as svc from '../services/dataModelService.js'

const cache = new Map() // pid -> { version, isBuiltin, model, data }
const inflight = new Map() // pid -> Promise
let activePid = null
let snapshot = { pid: null, model: builtinModel(), loading: false, error: null, epoch: 0 }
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

/** Aktif projenin model görünümü (yoksa yerleşik). */
export const getModel = () => snapshot.model
export const getModelVersion = () => snapshot.model.version

function put(pid, data) {
  const model = makeModel(data)
  cache.set(pid, { version: model.version, isBuiltin: model.isBuiltin, model, data })
  if (pid === activePid) emit({ model, error: null })
  return model
}

/** Aktif projeyi değiştirir; önbellekte varsa hemen o model, yoksa yerleşik model görünür. */
export function setActiveProject(pid) {
  if (pid === activePid) return
  activePid = pid || null
  const hit = pid ? cache.get(pid) : null
  emit({ pid: activePid, model: hit?.model || builtinModel(), loading: false, error: null })
}

/** Modeli sunucudan okur (tek uçuş). Hata: son bilinen model korunur. */
export function loadModel(pid) {
  if (!pid) return Promise.resolve(builtinModel())
  if (inflight.has(pid)) return inflight.get(pid)
  if (pid === activePid) emit({ loading: true })
  const p = svc
    .getDataModel(pid)
    .then((data) => put(pid, data))
    .catch((err) => {
      if (pid === activePid) emit({ error: err })
      return cache.get(pid)?.model || builtinModel()
    })
    .finally(() => {
      inflight.delete(pid)
      if (pid === activePid) emit({ loading: false })
    })
  inflight.set(pid, p)
  return p
}

/**
 * Sürüm kontrolü: önbellekteki sürüm sunucununkiyle aynıysa yeniden okumaz; farklıysa (ya da önbellek
 * boşsa ya da `force`) modeli okur. Sürüm ucu başarısızsa model okunmaya çalışılır (yerleşiğe düşer).
 */
export async function syncModel(pid, { force = false } = {}) {
  if (!pid) return builtinModel()
  const hit = cache.get(pid)
  if (!force && hit) {
    try {
      const v = await svc.getDataModelVersion(pid)
      if (Number(v?.version) === hit.version) return hit.model
    } catch {
      return hit.model
    }
  }
  return loadModel(pid)
}

/** Değiştiren uç yanıtındaki sürümü önbelleğe işler ve modeli yeniden okur. */
export async function noteMutation(pid, version) {
  const hit = cache.get(pid)
  if (hit && Number.isFinite(Number(version))) hit.version = Number(version)
  return loadModel(pid)
}

/** Yalnız testler için. */
export function resetDataModelStore() {
  cache.clear()
  inflight.clear()
  activePid = null
  snapshot = { pid: null, model: builtinModel(), loading: false, error: null, epoch: 0 }
  for (const fn of listeners) fn()
}

/** Yalnız testler için: modeli doğrudan yerleştirir (ağ yok). */
export function setModelForTest(data, pid = 'test') {
  activePid = pid
  const model = makeModel(data)
  cache.set(pid, { version: model.version, isBuiltin: model.isBuiltin, model, data })
  emit({ pid, model, loading: false, error: null })
  return model
}
