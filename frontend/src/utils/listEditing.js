// Browsers compare HTML "type" selectors without case. Derive this display-only
// attribute again on load, never from supplied styling or pasted attributes.
export function markListStyle(root) {
  for (const ol of root.querySelectorAll('ol[type], ol[data-list-mark]')) {
    const type = ol.getAttribute('type')
    if (/^[AaIi]$/.test(type || '')) ol.dataset.listMark = type
    else ol.removeAttribute('data-list-mark')
  }
}

// Keep the actual list nodes, including their inline marks, images and references.
// Limit nesting to Word's nine levels. Tab outside a list remains browser navigation.
export function listAtCaret(root) {
  const selection = root?.ownerDocument.getSelection()
  if (!selection?.rangeCount) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const nearest = (node) => (node.nodeType === 1 ? node : node.parentElement)?.closest('li')
  const first = nearest(range.startContainer)
  const last = nearest(range.endContainer)
  if (!first || !last || !root.contains(first) || first.parentElement !== last.parentElement)
    return null
  const list = first.parentElement
  if (!list.matches('ol,ul')) return null
  return { range, first, last, list }
}

function nesting(node, root) {
  let n = 0
  for (let el = node; el && el !== root; el = el.parentElement) if (el.matches('ol,ul')) n++
  return n
}

export function changeList(root, action) {
  const current = listAtCaret(root)
  if (!current) return false
  const { range, list, first, last } = current
  const doc = root.ownerDocument
  const start = range.startContainer,
    startAt = range.startOffset,
    end = range.endContainer,
    endAt = range.endOffset
  if (action === 'indent' || action === 'outdent') {
    const items = []
    for (let item = first; item; item = item.nextElementSibling) {
      items.push(item)
      if (item === last) break
    }
    if (action === 'indent') {
      const parent = first.previousElementSibling
      if (
        !parent?.matches('li') ||
        nesting(list, root) >= 9 ||
        items.some((item) => [...item.querySelectorAll('ol,ul')].some((n) => nesting(n, root) >= 9))
      )
        return false
      let sub = parent.lastElementChild
      if (!sub?.matches('ol,ul')) {
        sub = list.cloneNode(false)
        sub.removeAttribute('start')
        sub.removeAttribute('id')
        parent.append(sub)
      }
      sub.append(...items)
    } else {
      const parent = list.parentElement
      if (!parent.matches('li') || !root.contains(parent) || !parent.parentElement.matches('ol,ul'))
        return false
      if (last.nextElementSibling) {
        const tail = list.cloneNode(false)
        tail.removeAttribute('start')
        tail.removeAttribute('id')
        while (last.nextSibling) tail.append(last.nextSibling)
        last.append(tail)
      }
      parent.after(...items)
      if (!list.children.length) list.remove()
    }
  } else {
    if (!['bullet', '1', 'A', 'a', 'I', 'i'].includes(action)) return false
    const tag = action === 'bullet' ? 'ul' : 'ol'
    let target = list
    if (!list.matches(tag)) {
      target = doc.createElement(tag)
      while (list.firstChild) target.append(list.firstChild)
      list.replaceWith(target)
    }
    if (tag === 'ol' && action !== '1') target.setAttribute('type', action)
    else target.removeAttribute('type')
  }
  markListStyle(root)
  if (root.contains(start) && root.contains(end)) {
    const r = doc.createRange()
    r.setStart(
      start,
      Math.min(startAt, start.nodeType === 3 ? start.length : start.childNodes.length),
    )
    r.setEnd(end, Math.min(endAt, end.nodeType === 3 ? end.length : end.childNodes.length))
    const selection = doc.getSelection()
    selection.removeAllRanges()
    selection.addRange(r)
  }
  return true
}
