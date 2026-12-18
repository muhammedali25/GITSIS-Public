// Preserve native editing, copying, link and image actions. Reuse the exact
// menu on this record, including its permissions and disabled items.
export function openActionContext(event) {
  if (event.defaultPrevented || event.shiftKey || !event.currentTarget.contains(event.target))
    return
  if (
    event.target.closest(
      'input,button,select,textarea,label,a,img,[contenteditable],[role="menu"],[role="dialog"]',
    )
  )
    return
  const selection = window.getSelection()
  if (selection && !selection.isCollapsed && selection.containsNode?.(event.currentTarget, true))
    return
  const trigger = event.currentTarget.querySelector('button[data-action-menu]:not([disabled])')
  if (!trigger) return
  const { clientX, clientY } = event
  if (
    !trigger.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
    )
  ) {
    event.preventDefault()
    event.stopPropagation()
  }
}
