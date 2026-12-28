// Tartışma odağı bağlamı: belge görünümü (ya da bildirim derin bağı) bir zinciri odaklar,
// seçilen metni taslak çapası olarak iletir; kayıt paneli "Tartışmalar" sekmesini açar.
import { createContext, useContext, useEffect, useRef } from 'react'

export const DiscussionContext = createContext(null)
export const useDiscussionCtx = () => useContext(DiscussionContext)

// Only target comments already rendered by the authorized panel. A background
// refresh must not steal focus back from a draft or another conversation.
export function useCommentFocus(root, commentId, rows) {
  const handled = useRef(null)
  useEffect(() => {
    if (!commentId) {
      handled.current = null
      return
    }
    if (handled.current === commentId || !root.current) return
    const row = [...root.current.querySelectorAll('[data-comment-id]')].find(
      (el) => el.dataset.commentId === commentId,
    )
    if (!row) return
    const timer = setTimeout(() => {
      if (!row.isConnected || row.closest('[hidden]')) return
      row.focus({ preventScroll: true })
      row.scrollIntoView?.({ block: 'center' })
      handled.current = commentId
    }, 0)
    return () => clearTimeout(timer)
  }, [root, commentId, rows])
}
