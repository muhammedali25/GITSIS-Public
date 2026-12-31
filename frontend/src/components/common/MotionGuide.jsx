// Loaded only by the private demo. Reuse the actual interactive samples, not recordings.
import { useEffect, useRef, useState } from 'react'
import MotionSamples from './MotionSamples.jsx'
import EclipseSwitch from '../shell/EclipseSwitch.jsx'
import Logo from './Logo.jsx'
import ToolbarIcon from '../shell/ToolbarIcon.jsx'
import { prefersReducedMotion, subscribeMotion } from '../../utils/motion.js'
import '../../styles/motion-guide.css'

const tips = {
  1: [
    'Proje Ayarları',
    'Genel',
    'Proje adını düzenleyip Kaydet’e bas. Buradaki Hata kutusuyla başarısız kaydı ve yeniden denemeyi de görebilirsin.',
  ],
  2: [
    'Ayarlar',
    'Görünüm',
    'Sayfanın sağ altındaki Tamam’a bas. Sayfa kapanırken onay işareti çizilir.',
  ],
  4: [
    'Ayarlar',
    'Görünüm',
    'Tema kartında Açık, Koyu ve Sistem arasında geçiş yap. Seçili zemin yeni seçeneğe kayar.',
  ],
  5: [
    'Arayüz Yönetimi',
    'Arayüz kodu',
    'Kayıt bulunan bir satırda kodun yanındaki kopyalama simgesini kullan.',
    'Bu kart panoyu değiştirmez. Uygulamadaki düğme örnek kodu panoya kopyalar.',
  ],
  6: [
    'Yardım ve kaynaklar',
    'Kılavuz',
    'Bir konu aç. Oraya git bağlantısına yaklaş, ardından tıkla. Çerçeve çizilir ve ok ileri kayar.',
  ],
  7: [
    'Sol menü',
    'Sayfa sabitleme',
    'Sol menüyü genişlet. Bir sayfanın yanındaki raptiyeye bas, sonra tekrar basarak kaldır.',
  ],
  8: [
    'Üst çubuk',
    'Bildirimler',
    'Yeni bir okunmamış bildirim geldiğinde zil bir kez sallanır. Burada Yeni bildirim ile aynı tepkiyi tetikleyebilirsin.',
    'Örnek ortamda sunucudan yeni bildirim gelmez.',
  ],
  10: [
    'Proje Ayarları',
    'Proje İşlemleri',
    'Basılı tut düğmesini 0,9 saniye tut. İptal etmek için erken bırak.',
    'Bu örnek hiçbir projeyi arşivlemez. Uygulamadaki yetki ve onay adımları korunur.',
  ],
  12: [
    'Genel Bakış',
    'Proje raporu',
    'İşaretli yazıcıya bas. Raporu inceleyip tarayıcının yazdırma menüsünden PDF olarak kaydedebilirsin.',
    'Yalnızca örnek projenin verileri kullanılır.',
  ],
  13: [
    'Proje sözlüğü',
    'Kayıt yorumları',
    'Bir terimin yorumlarını açıp örnek bir yorum yaz. Uçak yalnızca başarılı gönderimden sonra hareket eder.',
    'Geçici projede yazdığın yorum bu sekmeyi yenilediğinde silinir.',
  ],
  14: [
    'Genel Bakış',
    'Doküman Haritası',
    'Harita kartındaki açma bağlantısının üzerine gel veya Tab ile odaklan. Ayrılınca etiket geri döner.',
  ],
  16: [
    'Doküman Haritası',
    'Hassas yakınlaştırma',
    'Sağdaki ışıklı tutamağı sürükle. Artı, eksi ve yön tuşları beşer puan değiştirir. Kadrana odaklanınca tekerleği de kullanabilirsin. Yüzdeye basınca %100’e dönersin.',
    'Harita ve Ürün Ağacı, büyük projelerin tamamını gösterebilmek için %50’nin altına da iner.',
  ],
  17: [
    'Yalnızca önizleme',
    'Termin seçimi',
    'Termin seç’e bas. Haftayı değiştir veya bir gün seç. Esc ile seçim yapmadan kapatabilirsin.',
    'GİTSİS tarih alanları tarayıcının kendi takvimini kullanıyor.',
  ],
  19: [
    'Ayarlar',
    'Modern Arka Plan',
    'Modern temada bir desenin üzerine gel ve Cam efekti kartındaki örneği izle. Tıklamadan uzaklaşırsan kayıtlı görünüme döner.',
  ],
  20: [
    'Belge Kalitesi',
    'Belge kalite analizi',
    'Bir dokümandaki Kalite ekranında analiz ilerledikçe gösterge gerçek tamamlanma oranını izler.',
    'Analiz hizmeti denemeye bağlı değil. Burada dört adımlık örnek üzerinden ilerleyebilirsin.',
  ],
}

function LensSample() {
  const [dark, set] = useState(() => document.documentElement.classList.contains('dark'))
  function change(mode) {
    set(mode === 'dark')
    document.documentElement.classList.toggle('dark', mode === 'dark')
  }
  return (
    <div className="gx-chrome mg-lens">
      <EclipseSwitch dark={dark} automatic={false} setMode={change} />
    </div>
  )
}

const code = (id) => String(id).padStart(2, '0')
const items = [
  [1, 'Kaydetme sonucu'],
  [2, 'Tamam mührü'],
  [4, 'Kayan seçim'],
  [5, 'Kopyalandı'],
  [6, 'Yolu çiz'],
  [7, 'Favoriye uçuş'],
  [8, 'Tek seferlik zil'],
  [10, 'Basılı tut ve onayla'],
  [12, 'Mini yazıcı'],
  [13, 'Kâğıt uçak'],
  [14, 'Yuvarlanan etiket'],
  [16, 'Hassas yakınlaştırma'],
  [17, 'Katlanan takvim'],
  [19, 'Canlı görünüm'],
  [20, 'Dalgalı ilerleme'],
]
const start = items.findIndex(([id]) => String(id) === document.documentElement.dataset.motionGuide)
const groups = ['Düğmeler', 'İkinci seçki']
const groupOf = (id) => (id > 10 ? 1 : 0)

export default function MotionGuide() {
  const [index, select] = useState(start < 0 ? 0 : start)
  const [round, reset] = useState(0)
  const [reduced, preference] = useState(prefersReducedMotion)
  const current = useRef(null)
  const [id, title] = items[index]
  const [area, target, text, note] = tips[id]
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const update = () => preference(prefersReducedMotion())
    const unsubscribe = subscribeMotion(update)
    if (query?.addEventListener) query.addEventListener('change', update)
    else query?.addListener?.(update)
    return () => {
      unsubscribe()
      if (query?.removeEventListener) query.removeEventListener('change', update)
      else query?.removeListener?.(update)
    }
  }, [])
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (window.parent !== window)
      window.parent.postMessage({ name: 'ofis:guide', id }, location.origin)
  }, [id])
  function step(delta) {
    select((i) => (i + delta + items.length) % items.length)
  }
  return (
    <div className="motion-guide">
      <header className="mg-top">
        <Logo size={32} />
        <strong>GİTSİS</strong>
        <span>Hareket rehberi</span>
        <LensSample />
        <a href="/" target="_blank" rel="noopener">
          GİTSİS’i aç <span aria-hidden="true">↗</span>
        </a>
      </header>
      <div className="mg-layout">
        <nav aria-label="Hareket seç">
          {groups.map((name, n) => (
            <section key={name}>
              <h2>{name}</h2>
              {items.map(
                ([key, label], i) =>
                  groupOf(key) === n && (
                    <button
                      type="button"
                      key={key}
                      ref={i === index ? current : undefined}
                      aria-current={i === index ? 'true' : undefined}
                      onClick={() => select(i)}
                    >
                      <span>{code(key)}</span>
                      {label}
                    </button>
                  ),
              )}
            </section>
          ))}
        </nav>
        <main className="mg-main">
          <div className="mg-heading">
            <div aria-live="polite">
              <small>
                {groups[groupOf(id)]} · {index + 1} / {items.length}
              </small>
              <h1>{title}</h1>
            </div>
            <div>
              <button type="button" aria-label="Önceki hareket" onClick={() => step(-1)}>
                <ToolbarIcon name="back" />
              </button>
              <button type="button" aria-label="Sonraki hareket" onClick={() => step(1)}>
                <ToolbarIcon name="forward" />
              </button>
            </div>
          </div>
          <div className="mg-stage">
            <div className="mg-caption">
              <span>İnteraktif örnek</span>
              <button type="button" onClick={() => reset((v) => v + 1)} aria-label="Örneği sıfırla">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 11a8 8 0 1 1 2 7M4 5v6h6" />
                </svg>
                Sıfırla
              </button>
            </div>
            <MotionSamples key={id + '-' + round} scene={id} en={false} />
          </div>
          {reduced && (
            <p role="status" className="mg-info">
              Hareketi azalt açık. Animasyonlar atlanır.
            </p>
          )}
          <section className="mg-use" key={id}>
            <small>Nerede kullanılıyor?</small>
            <h2>
              {area} <ToolbarIcon name="forward" /> {target}
            </h2>
            <p>{text}</p>
            {note && <p className="mg-info">{note}</p>}
            {id !== 17 && (
              <a target="_blank" rel="noopener" href={'/?ekran=' + id}>
                Uygulamada göster <span aria-hidden="true">↗</span>
              </a>
            )}
          </section>
          <p className="mg-foot">
            Örnek düğmeler proje verilerini değiştirmez. Uygulamada göster ile açılan geçici projede
            çerçeveli düğmeyi izle.
          </p>
        </main>
      </div>
    </div>
  )
}
