// Private, disposable example workspaces only. Never activate the target for the user.
import '../styles/motion-target.css'
import { prefersReducedMotion } from './motion.js'

function visible(selector, root = document) {
  if (!root) return
  for (const node of root.querySelectorAll(selector)) {
    if (node.closest('[hidden],[inert],[aria-hidden="true"]')) continue
    const box = node.getBoundingClientRect()
    if (box.width && box.height && getComputedStyle(node).visibility === 'visible') return node
  }
}
const byId = (name) => visible('[data-testid="' + name + '"]')

function locate(scene) {
  switch (scene) {
    case 1: {
      const save = byId('general-save')
      return save && !save.disabled
        ? [
            save,
            'Kaydet',
            'Yeni adı kaydetmek için buraya bas. Değişiklik yalnızca bu geçici projede kalır.',
          ]
        : [
            byId('general-name'),
            'Proje adı',
            'Örnek projenin adını değiştir. Ardından Kaydet düğmesini işaretleyeceğim.',
          ]
    }
    case 2:
      return [
        visible('.gx-prefs-foot .gp-done, .gp-done'),
        'Tamam',
        'Bu düğmeye bas. Ayarlar kapanırken onay işareti çizilir.',
      ]
    case 4:
      return [
        byId('account-theme-mode'),
        'Renk modu',
        'Açık, Koyu veya Sistem seçeneklerinden diğerine bas. Seçim zemininin kayışını izle.',
      ]
    case 5:
      return [
        visible('.ifm-copy'),
        'Arayüz kodunu kopyala',
        'İki sayfalı simgeye bas. Tarayıcı izin verirse örnek kod panoya kopyalanır.',
      ]
    case 6: {
      const topic =
        visible(
          '.gx-guide section:has([data-testid^="help-go-"]) h3 button[aria-expanded="true"]',
        ) || visible('.gx-guide section:has([data-testid^="help-go-"]) h3 button')
      const jump = topic && visible('[data-testid^="help-go-"]', topic.closest('section'))
      return jump && topic.getAttribute('aria-expanded') === 'true'
        ? [jump, 'Oraya git', 'Okun üzerine gel ve düğmeye bas. İlgili sayfa açılır.']
        : [
            topic,
            'Kılavuz konusunu aç',
            'İşaretli başlığa bas. Yanıtın içindeki Oraya git düğmesini göstereceğim.',
          ]
    }
    case 7: {
      const pin = visible('.gx-pin-row .gx-pin-page')
      const toggle = byId('rail-toggle')
      return pin
        ? [pin, 'Sayfayı sabitle', 'Raptiyeye bas. Tekrar basarak sabitlemeyi kaldırabilirsin.']
        : [
            toggle && toggle.getBoundingClientRect().right > 0 ? toggle : byId('topbar-menu'),
            'Sol menüyü aç',
            'Menüyü açınca sayfanın yanındaki raptiyeyi göstereceğim.',
          ]
    }
    case 8:
      return [
        visible('button.gx-notice'),
        'Bildirimler',
        'Zil yeni bildirim geldiğinde oynar. Deneme sitesinde bildirimi rehberdeki Yeni bildirim ile canlandırabilirsin.',
      ]
    case 10:
      return [
        byId('project-action-archive-btn'),
        'Arşivle',
        'Düğmeyi 0,9 saniye basılı tut. Erken bırakırsan iptal olur. Son onayda Vazgeç’i seçebilirsin.',
      ]
    case 12: {
      const print = visible('[data-demo-print]')
      return print
        ? [
            print,
            'Yazdır veya PDF olarak kaydet',
            'Tarayıcıdaki yazdırma penceresini aç. Hedef olarak PDF seçebilirsin.',
          ]
        : [
            byId('overview-report'),
            'Proje raporu',
            'Bu yazıcı simgesine bas. Örnek projenin raporu aşağıda açılır.',
          ]
    }
    case 13: {
      const send = byId('comment-submit')
      if (send) {
        if (
          send.hasAttribute('data-flying') ||
          send.querySelector('.oa11-send-copy > [aria-hidden="false"]:last-child')
        )
          return [send, 'Yorum gönderildi', 'Geçici proje içinde başka bir yorum da yazabilirsin.']
        return send.disabled
          ? [
              byId('comment-input'),
              'Yorum yaz',
              'Bir örnek yorum yaz. Sonra uçak simgeli düğmeyi göstereceğim.',
            ]
          : [send, 'Yorumu gönder', 'Uçağa bas. Yorum yalnızca bu örnek sayfada kalır.']
      }
      const comments = visible('[data-testid^="glossary-comments-"]')
      return comments
        ? [comments, 'Yorumlar', 'Yorumlar satırına bas.']
        : [
            visible('button[data-testid^="glossary-actions-"]'),
            'Terim işlemleri',
            'Üç noktaya bas. Sonra Yorumlar satırını göstereceğim.',
          ]
    }
    case 14:
      return [
        visible('button.oa11-roll'),
        'Doküman Haritası',
        'Üzerine gel veya Tab ile odaklan. Tıklayınca haritaya geçersin.',
      ]
    case 16:
      return [
        byId('dm-zoom-dial') || byId('pt-zoom-dial'),
        'Hassas yakınlaştırma',
        'Işıklı tutamağı yukarı veya aşağı sürükle. + ve − beşer puan değiştirir. Yüzdeye basarak %100’e dön.',
      ]
    case 19: {
      const pattern = visible('.gx-pattern:has(input:not(:checked))') || visible('.gx-pattern')
      return pattern
        ? [
            pattern,
            'Canlı görünüm',
            'Bir desenin üzerine gel. Cam efekti kartındaki önizleme değişir. Seçmek için tıkla.',
          ]
        : [
            visible('[data-testid="account-palette"] > :last-child'),
            'Modern temayı seç',
            'Desenleri görmek için Modern’i seç.',
          ]
    }
    case 20:
      return [
        byId('quality-job') || byId('quality-run'),
        'Belge kalite analizi',
        'Analiz bu düğmeden başlar. Denemede analiz sunucusu bağlı değil. Dört adımlık ilerlemeyi rehberde deneyebilirsin.',
      ]
    default:
      return []
  }
}

export function showTarget(value) {
  const scene = Number(value)
  const layer = document.createElement('div')
  layer.className = 'gs-guide-layer'
  layer.innerHTML =
    '<div class="gs-guide-ring" aria-hidden="true"></div>' +
    '<aside aria-label="Hareket rehberi"><div role="status"><strong></strong>' +
    '<p id="gs-guide-hint"></p></div><button type="button" aria-label="İşareti kapat">×</button>' +
    '<a target="_top">Rehbere dön</a></aside>'
  const ring = layer.firstElementChild
  const panel = layer.lastElementChild
  const title = panel.querySelector('strong')
  const hint = panel.querySelector('p')
  panel.querySelector('a').href = '/?animasyonlar=' + scene
  const controller = new AbortController()
  const opts = { signal: controller.signal }
  let target,
    frame,
    effect,
    message,
    end,
    waiting = true,
    seen = false
  function unmark() {
    effect?.cancel()
    if (!target) return
    resize?.unobserve(target)
    target.removeAttribute('data-gs-point')
    const ids = (target.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter((id) => id && id !== hint.id)
    if (ids.length) target.setAttribute('aria-describedby', ids.join(' '))
    else target.removeAttribute('aria-describedby')
    target = null
  }
  function dispose() {
    controller.abort()
    clearTimeout(end)
    clearTimeout(grace)
    cancelAnimationFrame(frame)
    observer.disconnect()
    resize?.disconnect()
    unmark()
    layer.remove()
  }
  function schedule() {
    if (!frame && !controller.signal.aborted) frame = requestAnimationFrame(refresh)
  }
  function refresh() {
    frame = 0
    if (document.hidden) return
    const [node, caption, instruction] = locate(scene)
    if (!node) {
      if (layer.isConnected) layer.remove()
      unmark()
      if (seen) {
        end ??= setTimeout(dispose, 1300)
        return
      }
      if (waiting) return
      title.textContent = 'Hareket rehberi'
      hint.textContent = 'Bu görünümde ilgili denetim bulunamadı. Rehberde örneği açabilirsin.'
      ring.hidden = true
      panel.style.left = '12px'
      panel.style.bottom = '12px'
      document.body.append(layer)
      return
    }
    clearTimeout(end)
    end = null
    seen = true
    const changed = node !== target
    if (changed) {
      unmark()
      target = node
      target.dataset.gsPoint = ''
      target.setAttribute(
        'aria-describedby',
        [target.getAttribute('aria-describedby'), hint.id].filter(Boolean).join(' '),
      )
      resize?.observe(node)
      node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    }
    if (caption !== message) {
      message = caption
      title.textContent = String(scene).padStart(2, '0') + ' · ' + caption
      hint.textContent = instruction
    }
    if (!layer.isConnected) document.body.append(layer)
    const bounds = node.getBoundingClientRect()
    const w = document.documentElement.clientWidth,
      h = window.innerHeight
    const x = bounds.left + bounds.width / 2,
      y = bounds.top + bounds.height / 2
    const outside = bounds.bottom <= 0 || bounds.top >= h || bounds.right <= 0 || bounds.left >= w
    layer.hidden = outside
    if (outside) return
    ring.hidden = false
    Object.assign(ring.style, {
      left: bounds.left - 5 + 'px',
      top: bounds.top - 5 + 'px',
      width: bounds.width + 10 + 'px',
      height: bounds.height + 10 + 'px',
    })
    if (changed && !prefersReducedMotion()) {
      effect = ring.animate?.(
        [
          { transform: 'scale(1.13)' },
          { transform: 'scale(1)' },
          { transform: 'scale(1.07)' },
          { transform: 'scale(1)' },
        ],
        { duration: 850, easing: 'ease-out' },
      )
    }
    const pw = panel.offsetWidth,
      ph = panel.offsetHeight,
      gap = 20
    const limit = (n, max) => Math.max(10, Math.min(n, max - 10))
    const right = bounds.right + gap + pw <= w - 10,
      left = bounds.left - gap - pw >= 10
    const under = bounds.bottom + gap + ph <= h - 10
    const side = (scene === 16 || (!under && bounds.top < ph + gap + 10)) && (right || left)
    let px = limit(x - pw / 2, w - pw),
      py = under ? bounds.bottom + gap : bounds.top - gap - ph
    if (side) {
      px = right ? bounds.right + gap : bounds.left - gap - pw
      py = limit(y - ph / 2, h - ph)
    }
    panel.dataset.arrow = side ? (right ? 'left' : 'right') : under ? 'top' : 'bottom'
    const tip = Math.max(16, Math.min(side ? ph - 16 : pw - 16, side ? y - py : x - px))
    panel.style.setProperty('--tip', tip + 'px')
    Object.assign(panel.style, { left: px + 'px', top: limit(py, h - ph) + 'px', bottom: 'auto' })
  }
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (r) => !layer.contains(r.target) && ![...r.addedNodes, ...r.removedNodes].includes(layer),
      )
    )
      schedule()
  })
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
  const grace = setTimeout(() => {
    waiting = false
    schedule()
  }, 6500)
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      'aria-expanded',
      'aria-hidden',
      'aria-pressed',
      'hidden',
      'disabled',
      'inert',
      'data-flying',
    ],
  })
  resize?.observe(panel)
  layer.querySelector('button').addEventListener('click', dispose, opts)
  window.addEventListener('resize', schedule, opts)
  window.addEventListener('scroll', schedule, { capture: true, passive: true, ...opts })
  document.addEventListener('visibilitychange', schedule, opts)
  document.addEventListener('transitionend', schedule, opts)
  document.addEventListener('animationend', schedule, opts)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') dispose()
    },
    opts,
  )
  window.addEventListener('pagehide', dispose, opts)
  schedule()
}
