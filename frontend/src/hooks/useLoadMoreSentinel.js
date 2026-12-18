// ============================================================================
//  useLoadMoreSentinel — sayfalı listelerde "sona yaklaşınca sonraki sayfayı yükle".
//  Listenin ALTINA konan bir gözcü öğeyi (ref) IntersectionObserver ile izler; görününce `onMore()` çağrılır.
//  IntersectionObserver yoksa (eski tarayıcı, jsdom) hiçbir şey yapmaz — "daha fazla göster" düğmesi her zaman
//  yedektir. `enabled` false iken (yükleniyor / sayfa kalmadı) izlenmez; böylece yinelenen istek atılmaz.
//    const sentinel = useLoadMoreSentinel(loadMore, Boolean(nextCursor) && !loading && !loadingMore)
//    <div ref={sentinel} aria-hidden="true" />
// ============================================================================
import { useCallback, useEffect, useRef } from 'react'

export default function useLoadMoreSentinel(onMore, enabled, { rootMargin = '400px' } = {}) {
  const fn = useRef(onMore)
  fn.current = onMore
  const nodeRef = useRef(null)
  const observer = useRef(null)

  const start = useCallback(() => {
    observer.current?.disconnect()
    observer.current = null
    const el = nodeRef.current
    if (!el || !enabled || typeof IntersectionObserver === 'undefined') return
    observer.current = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) fn.current?.()
      },
      { rootMargin },
    )
    observer.current.observe(el)
  }, [enabled, rootMargin])

  useEffect(() => {
    start()
    return () => {
      observer.current?.disconnect()
      observer.current = null
    }
  }, [start])

  // Callback ref: öğe sonradan görünürse (liste yüklendikten sonra) izleme yeniden başlar.
  return useCallback(
    (el) => {
      nodeRef.current = el
      start()
    },
    [start],
  )
}
