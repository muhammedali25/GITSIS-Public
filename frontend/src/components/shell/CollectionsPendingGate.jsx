// ============================================================================
//  CollectionsPendingGate.jsx — Tur 3 / P7: kendi verisiyle ERKEN çizilen bir sayfa (belge sayfası)
//  proje koleksiyonları (gereksinim / test / bağ listeleri) gelene dek GÖRÜNÜR ve KAYDIRILABİLİR
//  kalır, ama eylemleri (tıklama, çift tıklama, sürükleme, kısayol tuşları) bekletilir.
//
//  Neden: sayfanın birçok eylemi seçili kaydı koleksiyondan çözer (tam düzenleme formu, doğrulayan
//  test, çoğaltma, etki, türetme, kayıt paneli). Koleksiyon boşken bu eylemler YANLIŞ işi yapardı
//  (düzenleme yerine "yeni gereksinim" formu, boş çoğaltma, sessizce açılmayan pencere). Kapı bu
//  kısa aralıkta eylemi hiç başlatmaz ve "yükleniyor" bildirimini gösterir; koleksiyonlar gelince
//  her eylem eskisi gibi çalışır. Sarmalayıcı her zaman çizilir (display: contents): kapının
//  açılıp kapanması sayfayı yeniden bağlamaz, durum (seçim, kaydırma) korunur.
//
//  Tur 4 / Q2 — kapsam daraltıldı: yalnız KOLEKSİYONA bağımlı eylemler beklir. `data-gate-free`
//  işaretli bölgeler (kip anahtarı, çıktı menüsü, içindekiler / mini harita) bekleme sırasında da
//  çalışır; onlardan açılan menü (`aria-controls` ile bağlı) ve pencereler (role=dialog) de serbesttir.
//  İşaretsiz her şey (blok menüsü, düzenleme, türetme, çoğaltma, doğrulayan test, kayıt paneli,
//  silme ...) eskisi gibi bekler: eksik satırı okuyan eylem yine hiç başlamaz.
// ============================================================================
import { useEffect, useRef } from 'react'

// Bekleme sırasında serbest olan tuşlar: odak gezinmesi ve kaydırma (bir eylem başlatmazlar).
const FREE_KEYS = new Set([
  'Tab',
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

/** Hedef, bekleme sırasında serbest bırakılan bir bölgede mi? (saf DOM sorgusu; test edilir) */
export function isGateFree(target) {
  if (!(target instanceof Element)) return false
  if (target.closest('[data-gate-free]')) return true
  // Menüler gövdeye taşınır (portal): React'te kapının çocuğu, DOM'da dışarıda. Menüyü açan düğme
  // serbest bölgedeyse menü öğeleri de serbesttir.
  const menu = target.closest('[role="menu"]')
  if (menu?.id) {
    for (const el of document.querySelectorAll('[aria-controls]')) {
      if (el.getAttribute('aria-controls') === menu.id && el.closest('[data-gate-free]'))
        return true
    }
  }
  // Bekleme sırasında açık bir pencere yalnız serbest bir denetimden açılmış olabilir.
  return Boolean(target.closest('[role="dialog"],[aria-modal="true"]'))
}

/** Bekleme sırasında bu tuş olayı durdurulmalı mı? (saf; test edilir) */
export function blocksKey(e) {
  if (e.ctrlKey || e.metaKey) return false // tarayıcı kısayolları (kopyala, bul ...); sayfa bunları yok sayar
  return !(FREE_KEYS.has(e.key) && !e.altKey)
}

export default function CollectionsPendingGate({ pending, label, children }) {
  const ref = useRef(null)
  const pendingRef = useRef(pending)
  pendingRef.current = pending

  // Sayfanın belge düzeyindeki kısayolları (`document` keydown) odak gövdedeyken de çalışır:
  // pencerenin yakalama evresinde, hedef gövde ya da kapının içi ise durdurulur.
  useEffect(() => {
    if (!pending) return undefined
    const onKey = (e) => {
      if (!pendingRef.current) return
      const target = e.target
      const inside =
        target === document.body ||
        target === document.documentElement ||
        (ref.current && target instanceof Node && ref.current.contains(target))
      if (!inside || !blocksKey(e) || isGateFree(target)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [pending])

  // Fare / dokunma: olay sayfanın bileşenlerine hiç ulaşmaz. Basma olaylarının varsayılanı
  // engellenmez (metin seçimi, kaydırma çubuğu çalışır); tıklamanınki engellenir (bağlantı gezmez).
  const stop = (e) => {
    if (!pendingRef.current || isGateFree(e.target)) return
    e.stopPropagation()
  }
  const stopAndPrevent = (e) => {
    if (!pendingRef.current || isGateFree(e.target)) return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      ref={ref}
      className="contents"
      data-testid="collections-pending-gate"
      data-pending={pending ? 'true' : 'false'}
      aria-busy={pending ? 'true' : undefined}
      onClickCapture={stopAndPrevent}
      onDoubleClickCapture={stopAndPrevent}
      onAuxClickCapture={stopAndPrevent}
      onContextMenuCapture={stop}
      onMouseDownCapture={stop}
      onPointerDownCapture={stop}
      onTouchStartCapture={stop}
      onDragStartCapture={stopAndPrevent}
      onDropCapture={stopAndPrevent}
      onSubmitCapture={stopAndPrevent}
    >
      {children}
      {pending && (
        <div
          role="status"
          data-testid="collections-pending"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-ui-line bg-ui-surface px-4 py-2 text-sm text-ui-text-2 shadow-lg"
        >
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
          {label}
        </div>
      )}
    </div>
  )
}
