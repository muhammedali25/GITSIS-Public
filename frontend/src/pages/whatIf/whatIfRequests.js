import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { registerDirty } from '../../utils/unsavedChanges.js'

// A new read immediately hides the previous resource. Late responses never cross keys.
export function useRead(load) {
  const [round, setRound] = useState(0)
  const [state, setState] = useState(null)
  useEffect(() => {
    if (!load) return undefined
    const controller = new AbortController()
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ load, round, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ load, round, error })
      })
    return () => controller.abort()
  }, [load, round])
  const current = state?.load === load && state?.round === round ? state : null
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(load) && !current,
    reload: () => setRound((n) => n + 1),
  }
}

export function useWrite(onError) {
  const actor = useAuth().currentUser?.id
  const active = useRef(null)
  const [saving, setSaving] = useState(false)
  useLayoutEffect(() => () => active.current?.abort(), [])
  async function write(run, onSuccess) {
    if (active.current || !actor) return
    const controller = new AbortController()
    active.current = controller
    setSaving(true)
    try {
      const value = await run(controller.signal, actor)
      if (!controller.signal.aborted) onSuccess(value)
    } catch (error) {
      if (!controller.signal.aborted) onError(error)
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setSaving(false)
      }
    }
  }
  return { saving, write }
}

export function useDraftGuard(dirty) {
  useEffect(() => {
    if (!dirty) return undefined
    const clear = registerDirty()
    const beforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      clear()
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [dirty])
}
