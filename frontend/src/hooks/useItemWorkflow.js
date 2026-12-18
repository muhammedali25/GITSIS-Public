// ============================================================================
//  useItemWorkflow.js — Tek öğenin yaşam döngüsü görünümü (`GET …/workflow/items/:tip/:id`):
//  etkin durum, kullanılabilir geçişler ve engeller. Öğe / sürüm / onay durumu / kilit değişince
//  yeniden okunur; `reload()` geçiş ve hata sonrası elle çağrılır. Hata sessizdir (rozet eski
//  onay-durumu görünümüne düşer; yetki sınırı sunucudadır).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { getItemWorkflow } from '../services/workflowService.js'

export default function useItemWorkflow(entityType, id, deps = []) {
  const { projectId } = useApp()
  const [state, setState] = useState({ data: null, loading: false, error: null })
  const seq = useRef(0)
  const active = Boolean(entityType && id && projectId)

  const reload = useCallback(async () => {
    if (!active) return null
    const mine = ++seq.current
    setState((s) => ({ ...s, loading: true }))
    try {
      const data = await getItemWorkflow(projectId, entityType, id)
      if (mine === seq.current) setState({ data, loading: false, error: null })
      return data
    } catch (error) {
      if (mine === seq.current) setState({ data: null, loading: false, error })
      return null
    }
  }, [active, projectId, entityType, id])

  useEffect(() => {
    if (!active) {
      setState({ data: null, loading: false, error: null })
      return
    }
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps])

  return { ...state, reload, active }
}
