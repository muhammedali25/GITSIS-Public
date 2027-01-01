// Kısayolu olan komut fareyle seçilince tuşu 1,3 sn gösterir: oturumda komut başına bir kez,
// en çok 3 komut. Yazı `data-shortcut` değeridir; tuş bağları değişmez. Yalnız Modern.
import { raise } from './topLayer.js'

const taught = new Set()

function teach(event) {
  if (!event.detail || document.documentElement.dataset.palette !== 'modern') return
  const command = event.target.closest?.('[data-shortcut]')
  if (!command || command.getAttribute('aria-disabled') === 'true') return
  // Komutun içindeki başka düğme (yıldız, etki) komutun kendisi değildir.
  const pressed = event.target.closest('button, a, [role="option"], [role^="menuitem"]')
  if (pressed && pressed !== command && command.contains(pressed)) return
  const keys = command.dataset.shortcut
  if (!keys || taught.has(keys) || taught.size >= 3) return
  taught.add(keys)
  const area = command.getBoundingClientRect()
  const label = document.createElement('kbd')
  label.className = 'ui-kbd gx-shortcut-hint'
  label.setAttribute('aria-hidden', 'true')
  label.textContent = keys
  document.body.append(label)
  raise(label)
  const left = Math.min(window.innerWidth - label.offsetWidth - 8, area.right - label.offsetWidth)
  const top = Math.min(window.innerHeight - label.offsetHeight - 8, area.bottom + 4)
  label.style.left = `${Math.max(8, left)}px`
  label.style.top = `${Math.max(8, top)}px`
  window.setTimeout(() => label.remove(), 1300)
}

export function installShortcutHints() {
  document.addEventListener('click', teach, true)
  return () => {
    document.removeEventListener('click', teach, true)
    taught.clear()
  }
}
