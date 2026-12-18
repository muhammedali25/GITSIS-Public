// ============================================================================
//  useQueryTable — sorgu satırı DOLUYKEN tabloyu sunucudan besleyen kanca (sözleşme 19 §3.1, §14.1).
//  `POST …/query` { entity, q, sort, limit, cursor }: satırlar liste ucuyla AYNI biçimde döner, mevcut tablo
//  bileşeni aynen kullanılır. Sıralama sunucuda (`sort`), sayfalama `nextCursor` ("daha fazla" / sonsuz kaydırma).
//  Sorgu BOŞKEN hiçbir istek atılmaz (`active` false) — sayfa bugünkü istemci süzgecine döner.
//  Yarış koruması: her çalıştırma sıra numarası alır; eski yanıt yenisini ezmez. Sunucu hatası konumuyla saklanır.
//  `scope`: sayfanın kendi kısıtı (ör. tip kilidi) `( kullanıcı ) AND ( kapsam )` biçiminde sunucuya gider; hata konumu
//  kullanıcının metnine göre düzeltilir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { runQuery } from '../services/queryService.js'
import { normalizeQueryError, withScope } from '../utils/queryLang.js'

export const QUERY_PAGE_SIZE = 50
const MAX_LIMIT = 500

const IDLE = {
  status: 'idle',
  rows: [],
  total: 0,
  nextCursor: null,
  error: null,
  warnings: [],
  normalized: '',
  terms: [],
  stats: null,
  resultKey: null,
  resultBase: null,
}

/** Sunucu hatasını kullanıcının metnine göre düzeltir (kapsam sarmalayıcı kayması). */
export function adjustError(err, offset, userLength) {
  const e = normalizeQueryError(err)
  if (offset && e.position != null) {
    const p = e.position - offset
    if (p < 0 || p > userLength) return { ...e, position: null, column: null, length: null }
    return { ...e, position: p, column: p + 1 }
  }
  return e
}

export default function useQueryTable({
  projectId,
  entity,
  text,
  sort = null,
  scope = '',
  limit = QUERY_PAGE_SIZE,
  enabled = true,
  rev = '',
}) {
  const query = String(text ?? '').trim()
  const active = Boolean(enabled && projectId && query)
  const [state, setState] = useState(IDLE)
  const [loadingMore, setLoadingMore] = useState(false)
  const seq = useRef(0)
  const ctl = useRef(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const suppressUntil = useRef(0)
  const wrapped = useMemo(() => withScope(query, scope), [query, scope])
  // Optional result identity: consumers that switch scope must not export old
  // rows under a new heading while the replacement request is pending. Existing
  // consumers retain the same rows/loading behavior. rev keeps its debounce.
  const requestBase = JSON.stringify([projectId, entity, wrapped.text, sort])
  const requestBaseRef = useRef(requestBase)
  requestBaseRef.current = requestBase
  const activeRef = useRef(active)
  activeRef.current = active
  const requestKey = JSON.stringify([projectId, entity, wrapped.text, sort, rev])
  const requestKeyRef = useRef(requestKey)
  requestKeyRef.current = requestKey

  const run = useCallback(
    async ({ keepRows = false, size = limit } = {}) => {
      // A delayed revision refresh from an older scope must never acquire a
      // newer scope's identity or cancel that scope's request.
      if (!activeRef.current || requestBase !== requestBaseRef.current) return
      const mine = ++seq.current
      const resultKey = requestKeyRef.current
      ctl.current?.abort?.()
      const c = typeof AbortController !== 'undefined' ? new AbortController() : null
      ctl.current = c
      setState((s) => ({
        ...(keepRows ? s : { ...IDLE, rows: s.rows }),
        status: 'loading',
        error: null,
      }))
      try {
        const r = await runQuery(
          projectId,
          { entity, q: wrapped.text, ...(sort ? { sort } : {}), limit: Math.min(size, MAX_LIMIT) },
          c ? { signal: c.signal } : undefined,
        )
        if (mine !== seq.current) return
        setState({
          status: 'ready',
          resultKey,
          resultBase: requestBase,
          rows: r?.rows || [],
          total: r?.total ?? (r?.rows || []).length,
          nextCursor: r?.nextCursor || null,
          error: null,
          warnings: r?.warnings || [],
          normalized: r?.query?.normalized || '',
          terms: r?.highlight?.terms || [],
          stats: r?.stats || null,
        })
      } catch (err) {
        if (mine !== seq.current || err?.code === 'ERR_CANCELED') return
        setState((s) => ({
          ...s,
          status: 'error',
          rows: [],
          total: 0,
          nextCursor: null,
          error: adjustError(err, wrapped.offset, query.length),
        }))
      }
    },
    [projectId, entity, wrapped, sort, limit, query.length, requestBase],
  )

  // Sorgu / sıralama / kapsam değişince baştan çalıştır.
  useEffect(() => {
    if (!active) {
      seq.current += 1
      ctl.current?.abort?.()
      setState(IDLE)
      return undefined
    }
    run()
    return () => {
      seq.current += 1
      ctl.current?.abort?.()
    }
    // run kimliği yukarıdaki bağımlılıklardan türer
  }, [active, run])

  // Veri tazelenince (başka yoldan düzenleme) sessizce yeniden çalıştır; kendi hücre kaydımızdan sonra değil.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return undefined
    }
    if (!active) return undefined
    if (Date.now() < suppressUntil.current) return undefined
    const timer = setTimeout(() => {
      // A revision can arrive while the old request is pending. Do not leave
      // strict consumers waiting forever for a result for the new revision.
      if (stateRef.current.resultKey === requestKeyRef.current) return
      run({ keepRows: true, size: Math.max(limit, stateRef.current.rows.length) })
    }, 400)
    return () => clearTimeout(timer)
    // yalnız rev değişiminde
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev])

  const loadMore = useCallback(async () => {
    const s = stateRef.current
    if (!active || !s.nextCursor || loadingMore || s.resultBase !== requestBaseRef.current) return
    const mine = seq.current
    setLoadingMore(true)
    try {
      const r = await runQuery(projectId, {
        entity,
        q: wrapped.text,
        ...(sort ? { sort } : {}),
        limit,
        cursor: s.nextCursor,
      })
      if (mine !== seq.current) return
      setState((cur) => {
        const have = new Set(cur.rows.map((x) => x.id))
        return {
          ...cur,
          rows: [...cur.rows, ...(r?.rows || []).filter((x) => !have.has(x.id))],
          total: r?.total ?? cur.total,
          nextCursor: r?.nextCursor || null,
        }
      })
    } catch (err) {
      if (mine === seq.current)
        setState((cur) => ({ ...cur, error: adjustError(err, wrapped.offset, query.length) }))
    } finally {
      setLoadingMore(false)
    }
  }, [active, loadingMore, projectId, entity, wrapped, sort, limit, query.length])

  /** Hücre kaydından dönen satırı yerinde değiştirir (tüm sonuç yeniden çalışmaz). */
  const patchRow = useCallback((row) => {
    if (!row?.id) return
    suppressUntil.current = Date.now() + 2500
    setState((s) =>
      s.rows.some((x) => x.id === row.id)
        ? { ...s, rows: s.rows.map((x) => (x.id === row.id ? row : x)) }
        : s,
    )
  }, [])

  return {
    ...state,
    requestKey,
    active,
    loading: state.status === 'loading',
    loadingMore,
    hasMore: Boolean(state.nextCursor),
    loadMore,
    refetch: () => run({ keepRows: true, size: Math.max(limit, stateRef.current.rows.length) }),
    patchRow,
  }
}
