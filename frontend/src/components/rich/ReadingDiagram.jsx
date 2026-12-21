import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { DIAGRAM_ATTR, decodeDiagram } from '../common/diagram/diagramModel.js'
import DiagramImageDialog, { previewSource } from '../common/diagram/DiagramImageDialog.jsx'
import { useDiagramText } from '../common/diagram/useDiagramText.js'
import MapContextMenu from '../docmap/MapContextMenu.jsx'
import { isMenuKey } from '../ui/actionContext.js'

// Reading mode only. Never offer editing or file operations outside the
// writing session. Use the same already-authorized image as RichContent.
export default function ReadingDiagram({ root, html, onComments }) {
  const [active, setActive] = useState(null)
  const { paused } = useDocumentWindow()
  const t = useDiagramText()
  const en = useLangOptional()?.lang === 'en'
  useEffect(() => {
    const host = root.current
    if (!host || paused) return
    const images = [...host.querySelectorAll('img[' + DIAGRAM_ATTR + ']')].filter(
      (img) => !img.closest('a,button,[contenteditable]'),
    )
    const cleanups = images.map((image) => {
      const attrs = [
        'tabindex',
        'role',
        'aria-haspopup',
        'aria-keyshortcuts',
        'title',
        'aria-label',
      ]
      const prior = attrs.map((k) => image.getAttribute(k))
      image.tabIndex = 0
      image.setAttribute('role', 'button')
      image.setAttribute('aria-haspopup', 'menu')
      image.setAttribute('aria-keyshortcuts', 'ContextMenu Shift+F10')
      const label = en ? 'Diagram Actions' : 'Diyagram İşlemleri'
      image.title = label
      image.setAttribute('aria-label', [label, image.alt].filter(Boolean).join(' · '))
      image.classList.add('ui-focus', 'cursor-pointer')
      const show = (e) => {
        if (e.defaultPrevented || !host.contains(image) || host.closest('[inert],[hidden]')) return
        const key = e.type === 'keydown'
        if (key && !isMenuKey(e) && !['Enter', ' '].includes(e.key)) return
        if (!key && (e.shiftKey || e.ctrlKey || e.metaKey)) return
        const selection = window.getSelection()
        if (!key && selection && !selection.isCollapsed && selection.containsNode?.(host, true))
          return
        const source = image.getAttribute(DIAGRAM_ATTR)
        const src = previewSource(image)
        if (!src || !decodeDiagram(source)) return
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat) return
        image.focus({ preventScroll: true })
        const rect = image.getBoundingClientRect()
        const anchor =
          key || !(e.clientX || e.clientY)
            ? { x: rect.left + 8, y: rect.top + 8 }
            : { x: e.clientX, y: e.clientY }
        setActive({ image, source, src, anchor })
      }
      const events = ['contextmenu', 'keydown', 'click']
      for (const name of events) image.addEventListener(name, show)
      return () => {
        for (const name of events) image.removeEventListener(name, show)
        image.classList.remove('ui-focus', 'cursor-pointer')
        attrs.forEach((k, i) =>
          prior[i] === null ? image.removeAttribute(k) : image.setAttribute(k, prior[i]),
        )
      }
    })
    return () => {
      for (const fn of cleanups) fn()
    }
  }, [root, html, paused, en])
  useEffect(() => {
    setActive(null)
  }, [html, paused])
  useEffect(() => {
    if (!active) return
    const host = root.current
    if (!host) return
    const watch = new MutationObserver(() => {
      if (
        !host.contains(active.image) ||
        previewSource(active.image) !== active.src ||
        active.image.getAttribute(DIAGRAM_ATTR) !== active.source
      )
        setActive(null)
    })
    watch.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [DIAGRAM_ATTR, 'src'],
    })
    return () => watch.disconnect()
  }, [root, active])
  if (
    !active ||
    paused ||
    !root.current?.contains(active.image) ||
    previewSource(active.image) !== active.src
  )
    return null
  const close = () => setActive(null)
  if (active.large)
    return createPortal(
      <DiagramImageDialog
        image={active.image}
        source={active.source}
        editing={false}
        close={close}
      />,
      document.fullscreenElement || document.body,
    )
  return (
    <MapContextMenu
      label={t('diagram')}
      anchor={active.anchor}
      portalTarget={active.image.closest('[role="dialog"]')}
      onClose={close}
      items={[
        {
          key: 'view',
          label: t('largeView'),
          onSelect: () => setActive({ ...active, large: true }),
        },
        ...(onComments
          ? [
              {
                key: 'comments',
                label: en ? 'Open Comments' : 'Yorumları Aç',
                onSelect: onComments,
              },
            ]
          : []),
      ]}
    />
  )
}
