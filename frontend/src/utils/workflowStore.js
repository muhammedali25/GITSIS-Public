// ============================================================================
//  workflowStore.js — Yaşam döngüsü önbelleği (React dışı). İki veri, ikisi de TEK çağrıyla:
//   * tanımlar (`GET /workflows`): durum adları, rozet rengi, düzenleyici — proje başına;
//   * toplu durum (`GET /workflow/item-states`): tablo ve belge rozetleri — proje + öğe tipi başına
//     (kimlik verilmez: tüm proje tek çağrı, pencereli tablolarda satır başına istek YOK).
//  `invalidate(pid)` (geçiş, tanım değişikliği, onay) abonelere haber verir; hook'lar yeniden okur.
//  Sözleşme 15 §4.4, §7.
// ============================================================================
import * as svc from '../services/workflowService.js'

const defs = new Map() // pid -> { version, data }
const states = new Map() // `${pid}:${type}` -> { rows }
const inflight = new Map()
const listeners = new Set()
let epoch = 0

export const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const getEpoch = () => epoch

function emit() {
  epoch += 1
  for (const fn of listeners) fn()
}

function once(key, make) {
  if (inflight.has(key)) return inflight.get(key)
  const p = make().finally(() => inflight.delete(key))
  inflight.set(key, p)
  return p
}

export const cachedDefinitions = (pid) => defs.get(pid)?.data || null
export const cachedStates = (pid, type) => states.get(`${pid}:${type}`)?.rows || null

/** Tanımlar (önbellekten; `force` ile yeniden). Hata: son bilinen değer ya da null. */
export function loadDefinitions(pid, { force = false } = {}) {
  if (!pid) return Promise.resolve(null)
  if (!force && defs.has(pid)) return Promise.resolve(defs.get(pid).data)
  return once(`d:${pid}`, async () => {
    try {
      const data = await svc.listWorkflows(pid)
      defs.set(pid, { version: data?.version ?? 0, data })
      emit()
      return data
    } catch {
      return defs.get(pid)?.data || null
    }
  })
}

/** Toplu durum satırları (tek çağrı). Hata: son bilinen satırlar ya da boş. */
export function loadStates(pid, type, { force = false } = {}) {
  if (!pid || !type) return Promise.resolve([])
  const key = `${pid}:${type}`
  if (!force && states.has(key)) return Promise.resolve(states.get(key).rows)
  return once(`s:${key}`, async () => {
    try {
      const res = await svc.getItemStates(pid, type)
      // Model sürümü değiştiyse tanımlar da eskidir.
      if (res?.version != null && defs.has(pid) && defs.get(pid).version !== res.version)
        await loadDefinitions(pid, { force: true })
      states.set(key, { rows: res?.data || [] })
      emit()
      return states.get(key).rows
    } catch {
      return states.get(key)?.rows || []
    }
  })
}

/** Bir projenin tüm yaşam döngüsü önbelleğini düşürür; abone hook'lar yeniden okur. */
export function invalidate(pid) {
  for (const k of [...states.keys()]) if (!pid || k.startsWith(`${pid}:`)) states.delete(k)
  if (pid) defs.delete(pid)
  else defs.clear()
  emit()
}

/** Yalnız toplu durumu düşürür (geçiş sonrası; tanımlar aynı). */
export function invalidateStates(pid) {
  for (const k of [...states.keys()]) if (!pid || k.startsWith(`${pid}:`)) states.delete(k)
  emit()
}

/** Testler için tam sıfırlama. */
export function resetWorkflowStore() {
  defs.clear()
  states.clear()
  inflight.clear()
  epoch = 0
}
