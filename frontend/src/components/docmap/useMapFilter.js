// ============================================================================
//  useMapFilter.js — Harita süzgeci (madde 6) adres sorgusunda: `dmHideKinds` / `dmHideStatus`
//  (gizlenen bağ türleri / belge durumları). Yeniden yüklemede korunur. Yönlendirici yoksa
//  (bağımsız kullanım, testler) bileşen içi durum.
// ============================================================================
import { useCallback, useMemo, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { parseFilter, writeFilter } from './mapTools.js'

const NONE = new URLSearchParams()

function useParams() {
  const inRouter = useInRouterContext()
  const [local, setLocal] = useState(NONE)
  // Yönlendirici bağlamı bir bileşenin ömrü boyunca değişmez; kanca sırası kararlıdır.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const router = inRouter ? useSearchParams() : null
  return router || [local, (fn) => setLocal((p) => (typeof fn === 'function' ? fn(p) : fn))]
}

export function useMapFilter() {
  const [params, setParams] = useParams()
  const key = `${params.get('dmHideKinds') || ''}|${params.get('dmHideStatus') || ''}`
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filter = useMemo(() => parseFilter(params), [key])
  const setFilter = useCallback(
    (next) => setParams((prev) => writeFilter(prev, next), { replace: true }),
    [setParams],
  )
  return [filter, setFilter]
}

export default useMapFilter
