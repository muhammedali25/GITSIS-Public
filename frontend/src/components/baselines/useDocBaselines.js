// ============================================================================
//  useDocBaselines.js — Bir belgenin baseline listesi (GET …/baselines) için küçük okuyucu.
//  { data, lastBaseline, changedSinceBaseline, currentVersionLabel, loading, error, reload }
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { listDocBaselines } from '../../services/docBaselineService.js'

export function useDocBaselines(projectId, docId, { includeSafety = false, enabled = true } = {}) {
  const [state, setState] = useState({ loading: true, res: null, error: null })
  const seq = useRef(0)
  const reload = useCallback(async () => {
    if (!projectId || !docId || !enabled) return null
    const my = ++seq.current
    try {
      const res = await listDocBaselines(projectId, docId, { includeSafety })
      if (my === seq.current) setState({ loading: false, res, error: null })
      return res
    } catch (error) {
      if (my === seq.current) setState((s) => ({ loading: false, res: s.res, error }))
      return null
    }
  }, [projectId, docId, includeSafety, enabled])
  useEffect(() => {
    setState({ loading: true, res: null, error: null })
    reload()
    return () => {
      seq.current += 1
    }
  }, [reload])
  const res = state.res
  return {
    data: res?.data || [],
    lastBaseline: res?.lastBaseline || null,
    changedSinceBaseline: res?.changedSinceBaseline ?? null,
    currentVersionLabel: res?.currentVersionLabel || '',
    loading: state.loading,
    error: state.error,
    reload,
  }
}
