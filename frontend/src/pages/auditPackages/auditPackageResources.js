import { useEffect, useRef, useState } from 'react'

export const POLL_MS = 1500
const noPolling = () => false

export function useAuditRead(load, shouldPoll = noPolling) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let controller
    let timer

    function stop() {
      controller?.abort()
      clearTimeout(timer)
    }

    async function fetchLatest() {
      stop()
      if (document.hidden) return
      const request = new AbortController()
      controller = request
      try {
        const data = await load(request.signal)
        if (request.signal.aborted) return
        setState({ data, error: null, loading: false })
        if (shouldPoll(data)) timer = setTimeout(fetchLatest, POLL_MS)
      } catch (error) {
        if (!request.signal.aborted) setState({ data: null, error, loading: false })
      }
    }

    fetchLatest()
    document.addEventListener('visibilitychange', fetchLatest)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', fetchLatest)
    }
  }, [load, shouldPoll, revision])

  return {
    ...state,
    reload: () => {
      setState((previous) => ({ ...previous, loading: true, error: null }))
      setRevision((previous) => previous + 1)
    },
  }
}

export const packageIsRunning = (pkg) => pkg.status === 'queued' || pkg.status === 'generating'
export const packagesAreRunning = (packages) => packages.some(packageIsRunning)

export function useAuditAction() {
  const current = useRef({ active: true, busy: false })
  const [state, setState] = useState({ busy: false, error: null })

  useEffect(() => {
    const scope = current.current
    scope.active = true
    return () => {
      scope.active = false
    }
  }, [])

  async function run(action, onSuccess) {
    const scope = current.current
    if (scope.busy) return
    scope.busy = true
    setState({ busy: true, error: null })
    try {
      const data = await action()
      if (!scope.active) return
      onSuccess?.(data)
      setState({ busy: false, error: null })
    } catch (error) {
      if (scope.active) setState({ busy: false, error })
    } finally {
      scope.busy = false
    }
  }

  return { ...state, run, clear: () => setState({ busy: false, error: null }) }
}
