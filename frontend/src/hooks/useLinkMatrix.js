// ============================================================================
//  useLinkMatrix.js — V6 "Bağ matrisi" verisi (plan 3.2): sayfalı satırlar, katalog, kayıtlı görünümler.
//
//  * Okuma kapsamı: istekler yalnız `useReadAccessScope` hazırken gider ve kapsam anahtarı (kullanıcı,
//    rol, izin matrisi, veri modeli bileşenleri) değişince eski veri HEMEN düşer; yeni yetki
//    kimliğine eski yanıt yazılamaz.
//  * Sıra koruması: her yeni istek gövdesi (hazır görünüm, kapsam, satır biçimi, sütunlar, eksikler, dil)
//    bir sıra numarası alır; önceki istek iptal edilir (AbortController) ve geç gelen yanıtı yok sayılır.
//    "Daha fazla" sayfası da aynı sıraya bağlıdır.
//  * Düzenlenebilirlik: görünen sayfanın gereksinim satırları için TEK toplu `POST /editability`
//    (planlanan yöntem hücresi). Satır başına istek yoktur; yanıt aynı sıra korumasındadır.
//  * `reload()` yüklenmiş satır sayısı kadar ilk sayfayı yeniden ister (kayıttan sonra uyarılar, eksik
//    işaretleri ve özet sunucudan gelsin); eski satırlar yanıt gelene dek görünür kalır.
//  * İstek yoksa (gövde null: görünüm daha doküman bekliyor) önceki görünümün satırları kalmaz.
//  Ağ çağrıları services/linkMatrixService.js ve dataService (kayıtlı görünümler) üzerindendir.
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useAppOptional } from '../context/AppContext.jsx'
import useDataModel from './useDataModel.js'
import useReadAccessScope from './useReadAccessScope.js'
import {
  PAGE_DEFAULT,
  PAGE_MAX,
  getCatalogue,
  getLinkMatrix,
} from '../services/linkMatrixService.js'
import { getEditability } from '../services/queryService.js'
import * as data from '../services/dataService.js'
import { MATRIX_NAV_KEY, verificationInUse } from '../components/matrix/matrixModel.js'

const EDITABILITY_MAX = 1000
const EMPTY = Object.freeze({
  data: [],
  columns: [],
  summary: null,
  total: 0,
  nextCursor: null,
  preset: null,
  rows: null,
  scope: null,
})
const IDLE = Object.freeze({
  ...EMPTY,
  loading: false,
  loadingMore: false,
  error: null,
  ready: false,
})

// Özet eksik süzgecinden önce sayılır: yalnız `gaps` değişince önceki sayılar geçerlidir.
const summaryKeyOf = (body) => JSON.stringify({ ...body, gaps: undefined })

const isAbort = (e) =>
  e?.name === 'CanceledError' || e?.name === 'AbortError' || e?.code === 'ERR_CANCELED'

/** Yetki kimliğine bağlı istek ayarı: oturum sahibi değişirse apiClient isteği keser. */
function useScopedConfig(projectId) {
  const access = useReadAccessScope(projectId)
  const { currentUser } = useAuth()
  const actorId = currentUser?.id || null
  return { access, actorId }
}

/**
 * Matris satırları.
 * @param {object} p
 * @param {string} p.projectId
 * @param {object|null} p.body    istek gövdesi (cursor / limit hariç); null = istek yok
 * @param {boolean} [p.enabled]
 * @param {number}  [p.pageSize]
 * @param {boolean} [p.withEditability] gereksinim satırları için toplu /editability
 */
export default function useLinkMatrix({
  projectId,
  body,
  enabled = true,
  pageSize = PAGE_DEFAULT,
  withEditability = false,
}) {
  const { access, actorId } = useScopedConfig(projectId)
  const limit = Math.max(1, Math.min(PAGE_MAX, Math.floor(pageSize) || PAGE_DEFAULT))
  const bodyKey = useMemo(() => (body ? JSON.stringify(body) : ''), [body])
  const active = Boolean(enabled && access.enabled && projectId && body)
  const requestKey = active ? JSON.stringify([access.key, projectId, bodyKey, limit]) : ''

  const [state, setState] = useState(IDLE)
  const [editability, setEditability] = useState(() => new Map())
  const seq = useRef(0)
  const controller = useRef(null)
  const loaded = useRef(0)
  const bodyRef = useRef(body)
  bodyRef.current = body

  // Yetki kimliği değişince eski satırlar ve düzenlenebilirlik aynı çizimde düşer.
  const accessRef = useRef(access.key)
  if (accessRef.current !== access.key) {
    accessRef.current = access.key
    seq.current += 1
    controller.current?.abort()
    controller.current = null
    loaded.current = 0
  }
  const [shownAccess, setShownAccess] = useState(access.key)
  useLayoutEffect(() => {
    if (shownAccess === access.key) return
    setShownAccess(access.key)
    setState(IDLE)
    setEditability(new Map())
  }, [access.key, shownAccess])

  useEffect(
    () => () => {
      seq.current += 1
      controller.current?.abort()
    },
    [],
  )

  const configFor = useCallback(
    (signal) => ({ signal, ...(actorId ? { expectedActorId: actorId } : {}) }),
    [actorId],
  )

  const fetchEditability = useCallback(
    async (rows, mine, signal) => {
      if (!withEditability) return
      const ids = [
        ...new Set(rows.filter((r) => r.kind === 'requirement' && r.itemId).map((r) => r.itemId)),
      ].slice(0, EDITABILITY_MAX)
      if (!ids.length) return
      try {
        const res = await getEditability(projectId, 'requirement', ids, configFor(signal))
        if (mine !== seq.current || signal.aborted) return
        setEditability((cur) => {
          const next = new Map(cur)
          for (const item of res?.items || [])
            next.set(item.id, { ...item, contentFields: res.contentFields })
          return next
        })
      } catch {
        /* iyimser: bilinmeyen satır düzenlenebilir sayılır; sunucu yazmada yine denetler */
      }
    },
    [withEditability, projectId, configFor],
  )

  const fetchFirst = useCallback(
    async ({ keep = false, size = limit } = {}) => {
      const reqBody = bodyRef.current
      if (!reqBody) return null
      const mine = ++seq.current
      controller.current?.abort()
      const ctrl = new AbortController()
      controller.current = ctrl
      const summaryKey = summaryKeyOf(reqBody)
      setState((s) => ({
        ...(keep ? s : { ...s, ...EMPTY }),
        // Açık bayrak listesi yanıt beklerken kısalmasın.
        summary: keep || s.summaryKey === summaryKey ? s.summary : null,
        loading: true,
        loadingMore: false,
        error: null,
      }))
      if (!keep) setEditability(new Map())
      try {
        const res = await getLinkMatrix(
          projectId,
          { ...reqBody, limit: Math.min(PAGE_MAX, size) },
          configFor(ctrl.signal),
        )
        if (mine !== seq.current || ctrl.signal.aborted) return null
        const rows = res?.data || []
        loaded.current = rows.length
        setState({
          data: rows,
          columns: res?.columns || [],
          summary: res?.summary || null,
          summaryKey,
          total: res?.total ?? rows.length,
          nextCursor: res?.nextCursor || null,
          preset: res?.preset ?? null,
          rows: res?.rows ?? null,
          scope: res?.scope ?? null,
          loading: false,
          loadingMore: false,
          error: null,
          ready: true,
        })
        fetchEditability(rows, mine, ctrl.signal)
        return res
      } catch (e) {
        if (mine !== seq.current || ctrl.signal.aborted || isAbort(e)) return null
        setState((s) => ({ ...s, loading: false, error: e, ready: true }))
        return null
      }
    },
    [projectId, limit, configFor, fetchEditability],
  )

  useEffect(() => {
    if (!requestKey) {
      seq.current += 1
      controller.current?.abort()
      loaded.current = 0
      setState(IDLE)
      return
    }
    fetchFirst()
    // requestKey hazır görünüm, kapsam, sütunlar, eksikler, dil ve yetki kimliğini taşır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey])

  const loadMore = useCallback(async () => {
    const cursor = state.nextCursor
    const reqBody = bodyRef.current
    if (!cursor || !reqBody || state.loadingMore) return
    const mine = seq.current
    const ctrl = controller.current || new AbortController()
    controller.current = ctrl
    setState((s) => ({ ...s, loadingMore: true }))
    try {
      const res = await getLinkMatrix(
        projectId,
        { ...reqBody, limit, cursor },
        configFor(ctrl.signal),
      )
      if (mine !== seq.current || ctrl.signal.aborted) return
      const rows = res?.data || []
      setState((s) => {
        const merged = [...s.data, ...rows]
        loaded.current = merged.length
        return { ...s, data: merged, nextCursor: res?.nextCursor || null, loadingMore: false }
      })
      fetchEditability(rows, mine, ctrl.signal)
    } catch (e) {
      if (mine !== seq.current || ctrl.signal.aborted || isAbort(e)) return
      setState((s) => ({ ...s, loadingMore: false, error: e }))
    }
  }, [state.nextCursor, state.loadingMore, projectId, limit, configFor, fetchEditability])

  /** Yüklü satır sayısı kadar yeniden ister; satırlar yanıt gelene dek görünür kalır. */
  const reload = useCallback(
    () => (requestKey ? fetchFirst({ keep: true, size: Math.max(limit, loaded.current) }) : null),
    [requestKey, fetchFirst, limit],
  )

  /** Yerel (iyimser) satır güncellemesi: `fn(row) -> row`, `match(row)` seçer. */
  const updateRows = useCallback((match, fn) => {
    setState((s) => ({ ...s, data: s.data.map((r) => (match(r) ? fn(r) : r)) }))
  }, [])

  const editabilityOf = useCallback((itemId) => editability.get(itemId) || null, [editability])

  /** Satır dışı çağrılar (kayıt, dışa aktarma) için aynı yetki kimliğine bağlı ayar. */
  const requestConfig = useCallback(() => configFor(controller.current?.signal), [configFor])

  return {
    ...state,
    accessKey: access.key,
    accessReady: access.enabled,
    active,
    loadMore,
    reload,
    updateRows,
    editabilityOf,
    requestConfig,
  }
}

/** Sütun / hazır görünüm kataloğu (okunabilir sütun aileleri). Yetki kimliğine bağlı. */
export function useMatrixCatalogue(projectId, { enabled = true } = {}) {
  const { access, actorId } = useScopedConfig(projectId)
  const key = enabled && access.enabled && projectId ? `${access.key}|${projectId}` : ''
  const [state, setState] = useState({ key: '', catalogue: null, error: null })
  // Yeniden okurken eldeki katalog ekranda kalır (öznitelik eklendi / adı değişti / silindi).
  const [rev, setRev] = useState(0)
  const reload = useCallback(() => setRev((n) => n + 1), [])
  useEffect(() => {
    if (!key) return undefined
    const ctrl = new AbortController()
    getCatalogue(projectId, {
      signal: ctrl.signal,
      ...(actorId ? { expectedActorId: actorId } : {}),
    })
      .then((c) => !ctrl.signal.aborted && setState({ key, catalogue: c || null, error: null }))
      .catch((e) => {
        if (!ctrl.signal.aborted && !isAbort(e)) setState({ key, catalogue: null, error: e })
      })
    return () => ctrl.abort()
  }, [key, projectId, actorId, rev])
  const current = state.key === key
  return {
    reload,
    catalogue: current ? state.catalogue : null,
    error: current ? state.error : null,
    loading: Boolean(key) && !current,
  }
}

/**
 * Satırların proje listesindeki kayıtları ve projede doğrulama kullanılıp kullanılmadığı. Liste eksikse
 * ya da kullanıcı bütün test türlerini göremiyorsa ikincisi bilinmez (undefined): ekran tahmin yürütmez.
 * @returns {{ records: Map<string, object>, verificationUsed: boolean|undefined }}
 */
export function useMatrixRecords(projectId) {
  const app = useAppOptional()
  const { can } = useAuth()
  const { model, projectId: modelProject, loading, error } = useDataModel()
  const ours = Boolean(app && projectId && app.loadedProjectId === projectId)
  const requirements = ours ? app.requirements : null
  const testCases = ours ? app.testCases : null
  const links = ours ? app.links : null
  const cut = app?.listTruncated
  const complete =
    ours &&
    !app.loading &&
    !app.loadError &&
    !(cut?.requirements || cut?.testCases || cut?.links) &&
    modelProject === projectId &&
    !loading &&
    !error
  const records = useMemo(
    () => new Map([...(requirements || []), ...(testCases || [])].map((x) => [x.id, x])),
    [requirements, testCases],
  )
  const verificationUsed = useMemo(() => {
    if (!complete || ![requirements, testCases, links].every(Array.isArray)) return undefined
    const readable = model.testTypes({ active: false }).every((type) => {
      const component = model.componentOf(type)
      return component && can('read', component)
    })
    if (!readable) return undefined
    return verificationInUse({ requirements, testCases, links }, model.verificationLinkTypes)
  }, [complete, requirements, testCases, links, model, can])
  return { records, verificationUsed }
}

/** Matrisin kayıtlı görünümleri (kişisel + projeyle paylaşılan; navKey 'link-matrix'). */
export function useMatrixViews(projectId, { enabled = true } = {}) {
  const { access, actorId } = useScopedConfig(projectId)
  const key = enabled && access.enabled && projectId ? `${access.key}|${projectId}` : ''
  const [state, setState] = useState({ key: '', views: [], loaded: false })
  const seq = useRef(0)
  const load = useCallback(async () => {
    if (!key) return []
    const mine = ++seq.current
    try {
      const list = await data.listViews(projectId, MATRIX_NAV_KEY)
      const views = (Array.isArray(list) ? list : list?.data || []).filter(
        (v) => v && v.navKey === MATRIX_NAV_KEY,
      )
      if (mine === seq.current) setState({ key, views, loaded: true })
      return views
    } catch {
      // Yenileme başarısızsa eldeki liste kalır: seçili görünüm menüden düşmesin.
      if (mine === seq.current)
        setState((s) => ({ key, views: s.key === key ? s.views : [], loaded: true }))
      return []
    }
  }, [key, projectId])
  useEffect(() => {
    load()
  }, [load])
  // Başkası görünümü silmişse (404) de liste yenilenir ki seçim boşalsın. Yetkiyi sunucu denetler.
  const change = async (action) => {
    try {
      const out = await action()
      await load()
      return out
    } catch (e) {
      if (e?.status === 404) await load()
      throw e
    }
  }
  const current = state.key === key
  const views = current ? state.views : []
  return {
    views,
    personalViews: views.filter((v) => actorId && v.scope === 'user' && v.userId === actorId),
    loaded: current && state.loaded,
    reload: load,
    create: (payload) => change(() => data.createView(projectId, payload)),
    update: (id, payload) => change(() => data.updateView(projectId, id, payload)),
    // Başkası zaten sildiyse istenen olmuştur.
    remove: (id) =>
      change(() => data.deleteView(projectId, id)).catch((e) => {
        if (e?.status !== 404) throw e
      }),
  }
}
