// ============================================================================
//  useSuspectTotal — Projedeki şüpheli bağlantı sayısı. Tek kaynak "Şüpheli bağlantılar" ekranının
//  okuduğu GET /suspects yanıtıdır, bu yüzden sayı açılan listeyle aynıdır. `source` sayfanın kendi
//  verisidir, her yenilenişinde sayı da yeniden okunur. Henüz bilinmiyorsa null döner.
// ============================================================================
import { useEffect, useState } from 'react'
import { listSuspects } from '../services/changeService.js'

export function useSuspectTotal(projectId, source) {
  const [state, setState] = useState({ projectId: null, total: null })
  useEffect(() => {
    if (!projectId || !source) return undefined
    let live = true
    Promise.resolve()
      .then(() => listSuspects(projectId, { limit: 1 }))
      .then((res) => {
        if (!live || !Number.isInteger(res?.total)) return
        const { total } = res
        // Aynı sayı sayfayı yeniden çizdirmez.
        setState((now) =>
          now.projectId === projectId && now.total === total ? now : { projectId, total },
        )
      })
      // Sayı okunamazsa son bilinen kalır, sayfa yenilenince yeniden denenir.
      .catch(() => {})
    return () => {
      live = false
    }
  }, [projectId, source])
  return state.projectId === projectId ? state.total : null
}

export default useSuspectTotal
