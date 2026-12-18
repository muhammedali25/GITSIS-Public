// ============================================================================
//  usePagedReport.js — İmleçli (cursor) sayfalı rapor yükleyicisi: ilk sayfa, "daha fazla",
//  "tümünü yükle" (üst sınırlı). Eski isteğin yanıtı yeni süzgeci ezmez (epoch).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'

export const LOAD_ALL_MAX = 10000

export function usePagedReport(fetcher, params, { pageSize = 500, enabled = true, onError } = {}) {
  const [state, setState] = useState({ rows: [], summary: null, total: 0, next: null })
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const epoch = useRef(0)
  const key = JSON.stringify(params)
  const paramsRef = useRef(params)
  paramsRef.current = params
  const stateRef = useRef(state)
  stateRef.current = state

  const reload = useCallback(async () => {
    if (!enabled) return
    const my = ++epoch.current
    setLoading(true)
    try {
      const r = await fetcher({ ...paramsRef.current, limit: pageSize })
      if (my !== epoch.current) return
      setState({
        rows: r.data || [],
        summary: r.summary || null,
        total: r.total ?? 0,
        next: r.nextCursor || null,
      })
    } catch (e) {
      if (my === epoch.current) {
        setState({ rows: [], summary: null, total: 0, next: null })
        onError?.(e)
      }
    } finally {
      if (my === epoch.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher, pageSize, enabled, key])

  useEffect(() => {
    reload()
  }, [reload])

  const more = useCallback(
    async (all) => {
      setLoadingMore(true)
      const my = epoch.current
      try {
        let cursor = stateRef.current.next
        let acc = stateRef.current.rows
        while (cursor && acc.length < (all ? LOAD_ALL_MAX : Infinity)) {
          const r = await fetcher({ ...paramsRef.current, limit: pageSize, cursor })
          if (my !== epoch.current) return
          acc = [...acc, ...(r.data || [])]
          cursor = r.nextCursor || null
          setState((s) => ({ ...s, rows: acc, next: cursor }))
          if (!all) break
        }
      } catch (e) {
        onError?.(e)
      } finally {
        setLoadingMore(false)
      }
    },
    [fetcher, pageSize, onError],
  )

  return {
    ...state,
    loading,
    loadingMore,
    reload,
    loadMore: () => more(false),
    loadAll: () => more(true),
  }
}
