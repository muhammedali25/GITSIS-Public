// ============================================================================
//  useChangeRequest.js — Tek bir değişiklik talebini yükler ve yeniler (GET /change-requests/:id).
//  `apply(view)` bir eylemin döndürdüğü güncel görünümü doğrudan duruma yazar (ek istek yok).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { getChangeRequest } from '../../services/changeService.js'

export default function useChangeRequest(projectId, crId) {
  const [state, setState] = useState({ cr: null, loading: true, error: null })
  const seq = useRef(0)
  const reload = useCallback(async () => {
    if (!projectId || !crId) return null
    const my = ++seq.current
    try {
      const cr = await getChangeRequest(projectId, crId)
      if (my === seq.current) setState({ cr, loading: false, error: null })
      return cr
    } catch (error) {
      if (my === seq.current) setState((s) => ({ cr: s.cr, loading: false, error }))
      return null
    }
  }, [projectId, crId])
  useEffect(() => {
    setState({ cr: null, loading: true, error: null })
    reload()
    return () => {
      seq.current += 1
    }
  }, [reload])
  const apply = useCallback((cr) => {
    if (cr?.id) setState({ cr, loading: false, error: null })
  }, [])
  return { ...state, reload, apply }
}
