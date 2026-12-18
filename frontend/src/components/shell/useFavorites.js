// ============================================================================
//  useFavorites.js — Sık kullanılanlar (madde 23): kullanıcı başına, SUNUCUDA saklanır
//  (`/api/me/favorites`); paylaşılan küçük bir depo: yıldız, palet ve belge değiştirici
//  aynı listeyi görür. İlk kullanımda bir kez yüklenir; hata sessizdir (liste boş kalır).
//  Oturum değişince (çıkış / başka kullanıcı) sıfırlanır.
// ============================================================================
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { addFavorite, listFavorites, removeFavorite } from '../../services/shellPlusService.js'
import { readProfile } from '../../services/sessionStore.js'
import { useApp } from '../../context/AppContext.jsx'

const initialState = (userId = null) => ({
  userId,
  list: [],
  loaded: false,
  loading: null,
  pending: new Map(),
})
let state = initialState()
const listeners = new Set()
const emit = (next) => {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}
const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const snapshot = () => state

export const favoriteKey = (entityType, entityId) => `${entityType}:${entityId}`

/** Testler için: depoyu sıfırlar. */
export function resetFavoritesStore() {
  emit(initialState())
}

async function load(userId) {
  const request = Symbol()
  emit({ userId, loading: { request, changed: new Set(state.pending.keys()) } })
  try {
    const res = await listFavorites()
    if (state.loading?.request !== request) return
    // Keep local edits even if their writes finished before this older list arrived.
    const changed = (f) => state.loading.changed.has(favoriteKey(f.entityType, f.entityId))
    const rows = Array.isArray(res?.data) ? res.data : []
    const list = [...state.list.filter(changed), ...rows.filter((f) => !changed(f))]
    emit({ list, loaded: true, loading: null })
  } catch {
    if (state.loading?.request === request) emit({ loaded: true, loading: null })
  }
}

export function useFavorites() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot)
  const userId = readProfile()?.id ?? null
  useEffect(() => {
    if (!userId) return
    if (state.userId !== userId) emit(initialState(userId))
    if (!state.loaded && !state.loading) load(userId)
  }, [userId, s.userId])
  useEffect(() => {
    const reset = () => resetFavoritesStore()
    window.addEventListener('gitsis:auth-expired', reset)
    return () => window.removeEventListener('gitsis:auth-expired', reset)
  }, [])

  const has = useCallback(
    (entityType, entityId) =>
      s.list.some((f) => f.entityType === entityType && f.entityId === entityId),
    [s.list],
  )
  const isPending = (entityType, entityId) => s.pending.has(favoriteKey(entityType, entityId))
  const toggle = useCallback(async ({ projectId, entityType, entityId, code = '', title = '' }) => {
    const key = favoriteKey(entityType, entityId)
    if (state.pending.has(key)) return
    const request = Symbol(key)
    const matches = (f) => f.entityType === entityType && f.entityId === entityId
    const before = state.list
    const index = before.findIndex(matches)
    const was = index !== -1
    // İyimser güncelleme; sunucu reddederse geri alınır.
    emit({
      loading: state.loading && {
        ...state.loading,
        changed: new Set(state.loading.changed).add(key),
      },
      pending: new Map(state.pending).set(key, request),
      list: was
        ? before.filter((f) => !matches(f))
        : [
            { id: `tmp:${entityType}:${entityId}`, projectId, entityType, entityId, code, title },
            ...before,
          ],
    })
    try {
      if (was) await removeFavorite(entityType, entityId)
      else await addFavorite({ projectId, entityType, entityId })
      return !was
    } catch (err) {
      // Başka hedeflerdeki değişiklikleri ve yeni oturumun listesini koru.
      if (state.pending.get(key) !== request) return
      const list = state.list.filter((f) => !matches(f))
      if (was) list.splice(index, 0, before[index])
      emit({ list })
      throw err
    } finally {
      if (state.pending.get(key) === request) {
        const pending = new Map(state.pending)
        pending.delete(key)
        emit({ pending })
      }
    }
  }, [])
  const reload = useCallback(() => {
    const id = readProfile()?.id ?? null
    if (id) load(id)
  }, [])
  return { list: s.list, loaded: s.loaded, has, isPending, toggle, reload }
}

/** Etkin proje kimliği; AppContext yoksa (yalıtılmış çizim) null. */
export function useActiveProjectId() {
  try {
    return useApp()?.projectId ?? null
  } catch {
    return null
  }
}
