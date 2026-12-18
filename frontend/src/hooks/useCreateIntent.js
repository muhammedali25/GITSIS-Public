// ============================================================================
//  useCreateIntent — `?new=1` ile "Yeni ..." formunu açar (kabuktaki "Yeni" menüsü
//  ve komut paleti eylemleri sayfaya bu işaretle gelir). İşaret bir kez tüketilir
//  ve URL'den silinir; izin yoksa ya da liste yüklenmediyse yok sayılır.
// ============================================================================
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'

export function useCreateIntent(open, { ready = true, allowed = true } = {}) {
  const [params, setParams] = useSearchParams()
  const wants = params.get('new') === '1'
  useEffect(() => {
    if (!wants || !ready) return
    if (allowed) open()
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        next.delete('new')
        return next
      },
      { replace: true },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wants, ready, allowed])
}
