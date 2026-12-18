import { useLayoutEffect, useRef, useState } from 'react'
import { useCollectionsLoading } from '../../../utils/collectionsStatus.js'

export default function useDocumentInsight(
  load,
  { projectId, documentId, accessKey, refreshKey, check, offset },
) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  // Proje koleksiyonları arka planda gelirken (AppContext `loading`) yenileme anahtarı boş listelerden
  // hesaplanır; koleksiyonların GELİŞİ bir veri değişikliği değildir, yeniden okuma tetiklemez.
  // Sonraki her anahtar değişimi (kayıt, oy, bağ ...) eskisi gibi yeniden okur.
  const collectionsLoading = useCollectionsLoading()
  const refresh = useRef({ key: refreshKey, n: 0, provisional: collectionsLoading })
  if (refresh.current.key !== refreshKey) {
    const prev = refresh.current
    refresh.current = {
      key: refreshKey,
      n: prev.provisional ? prev.n : prev.n + 1,
      provisional: collectionsLoading,
    }
  } else if (refresh.current.provisional && !collectionsLoading) {
    refresh.current = { ...refresh.current, provisional: false }
  }
  const refreshSeq = refresh.current.n
  const scope = JSON.stringify([accessKey, projectId, documentId])
  const request = JSON.stringify([scope, check, offset, refreshSeq, attempt])
  const enabled = Boolean(accessKey && projectId && documentId)

  useLayoutEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    const { signal } = controller
    load(projectId, documentId, { check, offset, signal }).then(
      (data) => {
        if (!signal.aborted) setResult({ scope, request, data })
      },
      (error) => {
        if (!signal.aborted) setResult({ scope, request, error })
      },
    )
    return () => controller.abort()
  }, [check, documentId, enabled, load, offset, projectId, request, scope])

  return {
    data: enabled && result?.scope === scope ? result.data : null,
    error: enabled && result?.request === request ? result.error : null,
    loading: enabled && result?.request !== request,
    retry: () => setAttempt((count) => count + 1),
  }
}
