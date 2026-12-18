import { useCallback, useEffect, useRef, useState } from 'react'

const EMPTY = { request: null, loading: false, data: null, error: null, offset: 0, pages: 0 }

export default function useHistoryRequest(request, { rows, delay = 0 } = {}) {
  const [state, setState] = useState(EMPTY)
  const active = useRef(null)
  const load = useCallback(
    async (offset = 0) => {
      if (!request) return
      active.current?.abort()
      const controller = new AbortController()
      active.current = controller
      setState((previous) => ({
        ...(offset > 0 && previous.request === request ? previous : EMPTY),
        request,
        offset,
        loading: true,
        error: null,
      }))
      try {
        const result = await request(offset, controller.signal)
        if (controller.signal.aborted) return
        setState((previous) => ({
          ...previous,
          loading: false,
          data:
            offset > 0 && rows && previous.data
              ? { ...previous.data, ...result, [rows]: [...previous.data[rows], ...result[rows]] }
              : result,
          pages: previous.pages + 1,
        }))
      } catch (error) {
        if (controller.signal.aborted) return
        setState((previous) => ({ ...previous, loading: false, error }))
      }
    },
    [request, rows],
  )

  useEffect(() => {
    if (!request) return
    const timer = delay > 0 ? setTimeout(() => load(), delay) : null
    if (timer === null) load()
    return () => {
      if (timer !== null) clearTimeout(timer)
      active.current?.abort()
    }
  }, [delay, load, request])

  // Hide stale data even on the render before the previous request is aborted.
  const current = state.request === request ? state : EMPTY
  return {
    ...current,
    loading: Boolean(request) && (current === EMPTY || current.loading),
    retry: () => load(current.offset),
    more: () => {
      if (!current.loading && current.data?.nextOffset != null) load(current.data.nextOffset)
    },
  }
}
