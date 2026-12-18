// Proje seçim sayfası için: kullanıcının her projedeki "benden bekleyenler" sayısı
// (GET /api/me/work/counts -> byProject). Hata sessizdir (rozet isteğe bağlıdır).
import { useEffect, useState } from 'react'
import { getAllMyWorkCounts } from '../services/reviewService.js'
import { visibleWorkTotal } from './useWorkCounts.js'

export function useCrossProjectWork() {
  const [map, setMap] = useState({})
  useEffect(() => {
    let alive = true
    getAllMyWorkCounts()
      .then((res) => {
        if (!alive) return
        const m = {}
        for (const b of res?.byProject || []) m[b.projectId] = visibleWorkTotal(b.counts)
        setMap(m)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return map
}
