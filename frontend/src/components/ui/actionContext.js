// A row may contain multiple nested targets. Never borrow another record's menu.
const TARGET = '[data-context-target]'
// Only the originating control (or cell) should regain focus. Do not focus the
// trailing overflow button when the user is working in a wide grid.
export const actionOrigin = Symbol('actionOrigin')

// Let the target and React handlers run first. Internal menu requests use
// dispatchEvent's return value to distinguish an opened menu from a miss.
export function suppressBrowserMenu(target) {
  const suppress = (event) => {
    if (!event[actionOrigin] && !event.defaultPrevented) event.preventDefault()
  }
  target.addEventListener('contextmenu', suppress)
  return () => target.removeEventListener('contextmenu', suppress)
}
const nativeTarget =
  'input,button,select,textarea,label,a,img,video,audio,iframe,[contenteditable],[role="menu"],[role="textbox"],[data-native-context]'
export const isMenuKey = (event) =>
  event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')

function selectionIntersects(root) {
  const selection = root.ownerDocument.getSelection()
  if (!selection || selection.isCollapsed) return false
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i)
    if (!range.collapsed && range.intersectsNode(root)) return true
  }
  return false
}

export function openActionContext(event) {
  const { currentTarget: root, target } = event
  const keyboard = event.type === 'keydown'
  if (
    event.defaultPrevented ||
    (keyboard ? !isMenuKey(event) : event.shiftKey) ||
    !root.contains(target) ||
    !target.closest ||
    root.closest('[inert],[hidden],[aria-hidden="true"]')
  )
    return
  const bound = target.closest(TARGET)
  if (bound && bound !== root && root.contains(bound)) return
  const native = target.closest(nativeTarget)
  if (
    native &&
    !native.matches('button[data-context-delegate]:not(:disabled),a[data-context-delegate]') &&
    (root.contains(native) || native.matches('[contenteditable],[role="menu"]'))
  )
    return
  if (target.closest('[role="dialog"]') !== root.closest('[role="dialog"]')) return
  if (!keyboard && selectionIntersects(root)) return

  const candidates = [...root.querySelectorAll('button[data-action-menu]:not(:disabled)')].filter(
    (b) =>
      b.closest(TARGET) === root.closest(TARGET) &&
      !b.closest('[inert],[hidden],[aria-hidden="true"]'),
  )
  const own = candidates.filter((b) => b.hasAttribute('data-context-button'))
  const eligible = own.length ? own : candidates
  if (eligible.length !== 1) return
  const trigger = eligible[0]
  const request = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: keyboard ? 0 : event.clientX,
    clientY: keyboard ? 0 : event.clientY,
  })
  const source = target.closest('[tabindex],button,a[href]')
  request[actionOrigin] = { root, focus: source && root.contains(source) ? source : trigger }
  const opened = !trigger.dispatchEvent(request)
  if (opened) {
    event.preventDefault()
    event.stopPropagation()
  }
}

export const actionTarget = {
  'data-context-target': '',
  'aria-keyshortcuts': 'Shift+F10 ContextMenu',
  onContextMenu: openActionContext,
  onKeyDown: openActionContext,
}
