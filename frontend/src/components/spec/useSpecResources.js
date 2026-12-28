// ============================================================================
//  useSpecResources.js — Belge zinciri verisi için küçük önbellekli okuyucular.
//  Kabuk (ikincil gezinme, komut paleti) ve sayfalar AYNI listeyi paylaşır;
//  `invalidateSpecDocuments` bir değişiklikten sonra hepsini tazeler.
//    useSpecDocuments(pid)  -> { documents, truncated, loading, error, reload }
//    useDocumentTypes(pid)  -> { types, profile, loading, error, reload }
//    usePlannedMethods()    -> { methods:[{key,code,label}], labelOf(value) } (value: "T" ya da "T,A")
//  Aynı açılışta birkaç bileşen aynı kaynağı bağlarsa TEK istek gider: uçuştaki yükleme ve kısa
//  süre önce gelmiş veri paylaşılır (taksonomi oturum boyunca). Anahtar okuma kapsamını içerir;
//  başka bir kullanıcının / yetki kimliğinin listesi hiçbir zaman gösterilmez. `reload` ve
//  `invalidateSpecDocuments` her zaman yeniden okur.
// ============================================================================
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  PLANNED_METHOD_KEYS,
  parsePlannedMethods,
  plannedMethodCode,
  plannedMethodName,
} from '../../utils/plannedMethods.js'
import {
  getTaxonomy,
  listDocumentTypes,
  listSpecDocuments,
} from '../../services/specDocumentsService.js'
import { READ_CACHE_TTL_MS, invalidateReads, readScopeKey } from '../../utils/readCache.js'
import { taxonomyData } from '../../utils/taxonomy.js'

const stores = new Map() // anahtar -> { data, error, loading, subs:Set, seq, at }

// Kapsama bağlı anahtar: yetki kimliği değişince eski kapsamın verisi okunamaz.
const scoped = (key) => `${readScopeKey()}|${key}`

function storeOf(key) {
  let s = stores.get(key)
  if (!s) {
    s = { data: null, error: null, loading: false, subs: new Set(), seq: 0, at: 0 }
    stores.set(key, s)
  }
  return s
}

function notify(s) {
  for (const fn of s.subs) fn()
}

async function load(key, loader) {
  const s = storeOf(key)
  const seq = ++s.seq
  s.loading = true
  notify(s)
  try {
    const data = await loader()
    if (seq !== s.seq) return
    s.data = data
    s.error = null
    s.at = Date.now()
  } catch (err) {
    if (seq !== s.seq) return
    s.error = err
  } finally {
    if (seq === s.seq) {
      s.loading = false
      notify(s)
    }
  }
}

function useResource(key, loader, enabled = true, freshMs = READ_CACHE_TTL_MS) {
  const [, force] = useReducer((n) => n + 1, 0)
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  useEffect(() => {
    if (!key || !enabled) return undefined
    const s = storeOf(key)
    s.subs.add(force)
    // Uçuştaki ya da az önce gelmiş veri paylaşılır: ikinci bağlanan bileşen ikinci istek açmaz.
    const fresh = s.data != null && !s.error && Date.now() - s.at < freshMs
    if (!s.loading && !fresh) load(key, () => loaderRef.current())
    return () => {
      s.subs.delete(force)
    }
  }, [key, enabled, freshMs])
  const reload = useCallback(() => {
    if (!key) return null
    // Açık yenileme kısa ömürlü paylaşılan yanıtı da atlar.
    invalidateReads(() => true)
    return load(key, () => loaderRef.current())
  }, [key])
  const s = key ? storeOf(key) : { data: null, error: null, loading: false }
  return { data: s.data, error: s.error, loading: s.loading, reload }
}

/** Belge listesini (ve onu dinleyen herkesi) yeniden yükler. */
export function invalidateSpecDocuments(pid) {
  storeOf(scoped(`docs:${pid}`)).reloader?.()
}

export function useSpecDocuments(pid, enabled = true) {
  const key = pid ? scoped(`docs:${pid}`) : null
  const r = useResource(key, () => listSpecDocuments(pid), enabled)
  const s = key ? storeOf(key) : null
  if (s) s.reloader = r.reload
  const docs = Array.isArray(r.data?.data) ? r.data.data : []
  return {
    documents: docs,
    documentsLoaded: Array.isArray(r.data?.data),
    officeAvailable: r.error ? undefined : r.data?.officeAvailable,
    truncated: Boolean(r.data?.truncated),
    loading: r.loading && !r.data,
    error: r.error,
    reload: r.reload,
  }
}

export function useDocumentTypes(pid, enabled = true) {
  const key = pid ? scoped(`types:${pid}`) : null
  const r = useResource(key, () => listDocumentTypes(pid), enabled)
  return {
    types: Array.isArray(r.data?.types) ? r.data.types : [],
    profile: r.data?.profile || null,
    loading: r.loading && !r.data,
    error: r.error,
    reload: r.reload,
  }
}

export function usePlannedMethods() {
  const { lang } = useLang()
  // Taksonomi oturum boyunca değişmez: kabuğun (utils/taxonomy.js) yüklediği kopya varsa yeniden
  // istenmez; yoksa bir kez okunur ve bütün bağlanan bileşenler onu paylaşır.
  const r = useResource('taxonomy:methods', () => taxonomyData() || getTaxonomy(), true, Infinity)
  const methods = useMemo(() => {
    const server = Array.isArray(r.data?.plannedVerificationMethods)
      ? r.data.plannedVerificationMethods
      : null
    const l = lang === 'en' ? 'en' : 'tr'
    // Liste HER ZAMAN kanonik sıradadır (T, D, A, C, I); sunucu bir ad verdiyse o ad kullanılır.
    const byKey = new Map((server || []).map((m) => [m.key, m]))
    return PLANNED_METHOD_KEYS.map((k) => {
      const m = byKey.get(k)
      return {
        key: k,
        code: plannedMethodCode(k, lang),
        label: (m?.label && (m.label[l] || m.label.tr)) || plannedMethodName(k, lang),
      }
    })
  }, [r.data, lang])
  /** Değerin (tek ya da virgüllü çoklu) adları: "Test, Analiz". Bilinmeyen ham değer aynen döner. */
  const labelOf = useCallback(
    (value) => {
      if (!value) return ''
      const keys = parsePlannedMethods(value)
      if (!keys.length) return String(value)
      return keys.map((k) => methods.find((m) => m.key === k)?.label || k).join(', ')
    },
    [methods],
  )
  return { methods, labelOf }
}

/** Test yardımcısı: önbelleği sıfırla. */
export function resetSpecResources() {
  stores.clear()
}
