// Görev kutusu rozeti: aktif projedeki "benden bekleyenler" sayısı (yoklama, sekme gizliyken durur;
// kendi yazma işlemimizden hemen sonra da yeniden okunur).
import { useCallback, useEffect, useRef, useState } from 'react'
import { getMyWorkCounts } from '../services/reviewService.js'
import { useDataWritten } from '../utils/dataEvents.js'
import { useVisiblePolling } from './useVisiblePolling.js'

// Arayüzden kalkan bölümler (07-belge-onayi): gözden geçirme kampanyaları ve bulguları, madde başı
// onay satırları. Sunucu toplamı bunları da sayabilir; rozet ve İşlerim yalnız görünen işleri sayar.
// Yeni bölümler (documentApprovals, documentChangesRequested) sunucu toplamındadır.
export const HIDDEN_WORK_SECTIONS = [
  'campaignsToReview',
  'findingsToDisposition',
  'findingsToVerify',
  'approvalVotesRequested',
  'approvalsReturned',
]

/** Sunucu sayılarından görünen bekleyen iş toplamı (düzenleme kilitleri hariç, sunucudaki gibi). */
export function visibleWorkTotal(counts) {
  if (!counts) return 0
  const hidden = HIDDEN_WORK_SECTIONS.reduce((n, k) => n + (Number(counts[k]) || 0), 0)
  return Math.max(0, (Number(counts.total) || 0) - hidden)
}

export function useWorkCounts(projectId, { pollMs = 60 * 1000 } = {}) {
  const [state, setState] = useState({ projectId: null, counts: null })
  // Sıra koruması: geç gelen eski yanıt yenisinin üzerine yazılmaz.
  const sequence = useRef(0)
  const load = useCallback(async () => {
    if (!projectId) return
    const mine = ++sequence.current
    const res = await getMyWorkCounts(projectId)
    if (mine === sequence.current) setState({ projectId, counts: res?.counts || null })
  }, [projectId])
  useVisiblePolling(load, pollMs, { enabled: Boolean(projectId) })
  useDataWritten(load)
  // Proje değişince yoklama aralığı beklenmez: yeni projenin sayısı hemen okunur. (İlk açılışta ve
  // projesizden projeye geçişte yoklama zaten hemen çağırır; burada yinelenmez.)
  const seenProject = useRef(projectId)
  useEffect(() => {
    const prev = seenProject.current
    seenProject.current = projectId
    if (prev && projectId && prev !== projectId) load().catch(() => {})
  }, [projectId, load])
  // Proje değişince önceki projenin sayısı gösterilmez.
  const counts = state.projectId === projectId ? state.counts : null
  return { counts, total: visibleWorkTotal(counts), reload: load }
}
