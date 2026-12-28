// ============================================================================
//  ShellContext.jsx — Sayfaların yeni kabukla konuştuğu küçük bağlam:
//    v2          : yeni kabuk mu (Klasik görünümde false -> sayfalar eski düzeni korur)
//    setPanelOpen: yan panel açıkken ray otomatik daralır (dar ekranda yer açmak için)
//    setPageCrumbs: sayfa, konum izinin çalışma alanından SONRAKİ kısmını kendisi bildirir
//                  (örn. belge kodu › bölüm › madde); sayfa kapanınca null ile temizler
//    setPageActions: sayfa, açık kayda ait arama eylemlerini bildirir; kapanınca null ile temizler
// ============================================================================
import { createContext, useContext } from 'react'

const noop = () => {}
export const ShellContext = createContext({
  v2: false,
  setPanelOpen: noop,
  setPageCrumbs: noop,
  setPageActions: noop,
})
export const useShell = () => useContext(ShellContext)
