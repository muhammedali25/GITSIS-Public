// ============================================================================
//  RichTextContext.js — Zengin metin bileşenlerinin (düzenleyici, okuma çizimi, kalite ipuçları)
//  etkin proje kimliğini almasının hafif yolu. AppProvider sağlar; sağlayıcı yoksa (yalıtılmış
//  bileşen testi) `projectId` yoktur ve çizim ağ çağrısı yapmadan düz HTML'e düşer.
// ============================================================================
import { createContext, useContext } from 'react'

export const RichTextContext = createContext({ projectId: null })
export const ImageDocumentContext = createContext(null)
export const useImageDocument = () => useContext(ImageDocumentContext)

export function useRichProject() {
  return useContext(RichTextContext)?.projectId || null
}
