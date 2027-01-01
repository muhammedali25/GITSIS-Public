// ortakAn.js yüklenirken matchMedia ister; olmayan ortamda (jsdom) yalnız yükleme süresince verilir.
const eksik = typeof window !== 'undefined' && !window.matchMedia
if (eksik) window.matchMedia = () => ({ matches: false })

export const geriAl = () => {
  if (eksik) delete window.matchMedia
}
