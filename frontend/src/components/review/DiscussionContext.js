// Tartışma odağı bağlamı: belge görünümü (ya da bildirim derin bağı) bir zinciri odaklar,
// seçilen metni taslak çapası olarak iletir; kayıt paneli "Tartışmalar" sekmesini açar.
import { createContext, useContext } from 'react'

export const DiscussionContext = createContext(null)
export const useDiscussionCtx = () => useContext(DiscussionContext)
