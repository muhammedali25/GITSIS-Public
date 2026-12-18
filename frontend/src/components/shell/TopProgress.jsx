// ============================================================================
//  TopProgress.jsx — Ekranın üstünde ince, belirsiz ilerleme çubuğu. Proje açılırken ya da sayfa
//  verisi yüklenirken görünür; kısa yüklemelerde titremesin diye 150 ms gecikmeyle belirir.
//  Yalnız görseldir (aria-hidden): "Yükleniyor" metni sayfanın kendi durum satırındadır.
// ============================================================================
import { useEffect, useState } from 'react'
import '../../styles/motion-shell.css'

export default function TopProgress({ active, delay = 150 }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!active) {
      setShown(false)
      return undefined
    }
    const id = setTimeout(() => setShown(true), delay)
    return () => clearTimeout(id)
  }, [active, delay])
  if (!active || !shown) return null
  return (
    <div className="sx-progress" aria-hidden="true" data-testid="top-progress">
      <span />
    </div>
  )
}
