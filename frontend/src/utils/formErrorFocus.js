// ============================================================================
//  formErrorFocus.js — Gönderimden sonra ilk hatalı alana odak. Alan `aria-invalid="true"` alır
//  (bkz. ui/Field.jsx; hata metni alana `aria-describedby` ile bağlanır). Sunucu hatası geç
//  gelebilir: kısa süre beklenir, kullanıcı yazmaya ya da tıklamaya başlarsa bırakılır.
// ============================================================================
const INVALID = '[aria-invalid="true"]:not(:disabled)'
const WAIT_MS = 4000
let stop = () => {}

function watch(root) {
  stop()
  const focus = () => {
    const field = root.isConnected && root.querySelector(INVALID)
    if (!field) return
    stop()
    field.focus()
  }
  const changes = new MutationObserver(focus)
  changes.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-invalid'],
  })
  const frame = requestAnimationFrame(focus)
  const timer = setTimeout(() => stop(), WAIT_MS)
  const cancel = () => stop()
  document.addEventListener('keydown', cancel, true)
  document.addEventListener('pointerdown', cancel, true)
  stop = () => {
    stop = () => {}
    changes.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    document.removeEventListener('keydown', cancel, true)
    document.removeEventListener('pointerdown', cancel, true)
  }
}

document.addEventListener('submit', (event) => watch(event.target), true)
// Sorunu göstermek için tıklanabilir kalan gönder düğmeleri (`aria-disabled`) form göndermez.
document.addEventListener(
  'click',
  (event) => {
    const button = event.target.closest?.('[data-modal-footer] button[aria-disabled="true"]')
    if (button) watch(button.closest('[role="dialog"]'))
  },
  true,
)
