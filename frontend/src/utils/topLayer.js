// Açılır katmanı tarayıcının üst katmanına alır. Cam süzgeci (backdrop-filter) olan kap içindeki
// katmanı sayfanın altında bırakır ve `position: fixed` için yeni kök olur; üst katman ikisinden de
// etkilenmez. Öğe DOM'da yerinde kalır: odak, Tab sırası, Esc ve aria ilişkisi değişmez.
export function raise(node) {
  if (!node?.isConnected || typeof node.showPopover !== 'function') return
  node.setAttribute('popover', 'manual')
  if (!node.matches(':popover-open')) node.showPopover()
}

export function lower(node) {
  if (!node?.isConnected || typeof node.hidePopover !== 'function') return
  if (node.matches(':popover-open')) node.hidePopover()
  node.removeAttribute('popover')
}
