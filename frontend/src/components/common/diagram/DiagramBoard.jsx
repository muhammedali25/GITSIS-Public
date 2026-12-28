import { useId, useLayoutEffect, useRef, useState } from 'react'
import { drawDiagram, hitItem, nodeAt } from './diagramCanvas.js'
import { selectionBounds, selectionFrame } from './diagramInteraction.js'
import {
  GRID,
  WIDTH,
  HEIGHT,
  SHAPES,
  MAX_NODE_LABEL,
  MAX_EDGE_LABEL,
  portPoint,
  portToward,
  replaceItem,
  moveSelection,
  resizeNode,
  transformNode,
  dragSegment,
  linesOf,
} from './diagramModel.js'
import { useDiagramText } from './useDiagramText.js'
import { nearestOutline } from './diagramShapes.js'
import './diagramBoard.css'
import './diagramMotion.css'

const PALETTE = 'application/x-gitsis-shape'

function position(event) {
  const rect = event.currentTarget.getBoundingClientRect()
  const scale = rect.width / WIDTH || 1
  return {
    x: (event.clientX - rect.left) / scale,
    y: (event.clientY - rect.top) / (rect.height / HEIGHT || scale),
    scale,
  }
}

function linkAt(model, start, point, route) {
  const { x, y, scale } = point
  const from = start.item.id
  const link = {
    from,
    fromPort: start.port,
    point: { x, y },
    route: start.edge?.route || route || 'elbow',
  }
  if (start.at !== undefined) link.fromAt = start.at
  if (start.edge) {
    link.replacing = start.edge.id
    link.reverse = start.endpoint === 'from'
    link.end = start.edge.end
    if (start.edge.bends)
      link.bends = link.reverse ? [...start.edge.bends].reverse() : start.edge.bends
  }
  // A drop well inside the node picks a cardinal port. At its outline
  // follow the actual pointer, with a small magnetic area at each midpoint.
  const inside = nodeAt(model, x, y, from)
  const margin = (start.touch ? 24 : 16) / scale
  let target, nearest
  for (const node of inside ? [inside] : model.nodes) {
    if (
      node.id === from ||
      x < node.x - margin ||
      x > node.x + node.w + margin ||
      y < node.y - margin ||
      y > node.y + node.h + margin
    )
      continue
    const hit = nearestOutline(node, x, y)
    if (!inside && hit.distance > margin) continue
    if (!nearest || hit.distance < nearest.distance) {
      target = node
      nearest = hit
    }
  }
  if (!target) return link
  link.to = target.id
  const center =
    Math.hypot(x - target.x - target.w / 2, y - target.y - target.h / 2) <
    Math.min(target.w, target.h) / 4
  const preferred = portToward(target, center ? portPoint(start.item, start.port, start.at) : point)
  const projected = portPoint(target, nearest.port, nearest.at)
  const snap = portPoint(target, preferred)
  const close = Math.hypot(projected.x - snap.x, projected.y - snap.y) * scale < 4
  if (close || center || nearest.distance * scale > (start.touch ? 24 : 16)) link.toPort = preferred
  else {
    link.toPort = nearest.port
    link.toAt = nearest.at
  }
  return link
}

function completeLink(connect, drag, link) {
  const { from, to, fromPort, toPort, fromAt, toAt } = link
  const edge = drag.edge
  if (!edge && fromAt === undefined && toAt === undefined) connect(from, to, fromPort, toPort)
  else if (link.reverse) connect(to, from, toPort, fromPort, { fromAt: toAt, toAt: fromAt, edge })
  else connect(from, to, fromPort, toPort, { fromAt, toAt, edge })
}

function labelBox(item, model, layout) {
  if (item.type) return item
  const index = model.edges.indexOf(item)
  const label = layout?.labels?.[index]
  if (label) return label
  const line = layout?.lines?.[index] || linesOf(model)[index]
  const points = line?.points || (line ? [line.a, line.b] : [])
  let x = WIDTH / 2,
    y = HEIGHT / 2,
    longest = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length > longest) {
      x = (a.x + b.x) / 2
      y = (a.y + b.y) / 2
      longest = length
    }
  }
  return { x, y, w: 0, h: 0 }
}

function InlineLabel({ item, box: initialBox, change, close, scale }) {
  const t = useDiagramText()
  const [box] = useState(initialBox)
  const input = useRef(null)
  const original = useRef(item.label)
  const hintId = useId()
  useLayoutEffect(() => {
    input.current.focus({ preventScroll: true })
    input.current.select()
    input.current.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [])
  const width = Math.min(WIDTH, Math.max(160 / scale, box.w))
  const height = Math.min(HEIGHT, Math.max((item.type ? 68 : 42) / scale, box.h))
  const left = Math.max(0, Math.min(WIDTH - width, box.x + (box.w - width) / 2))
  const top = Math.max(0, Math.min(HEIGHT - height, box.y + (box.h - height) / 2))
  function keyDown(event) {
    event.stopPropagation()
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      change(original.current)
      close(true)
    } else if (event.key === 'Enter' && (!event.shiftKey || !item.type)) {
      event.preventDefault()
      close(true)
    }
  }
  return (
    <>
      <textarea
        ref={input}
        className="diagram-inline-label"
        aria-label={t('label')}
        aria-describedby={hintId}
        style={{
          left: (left / WIDTH) * 100 + '%',
          top: (top / HEIGHT) * 100 + '%',
          width: (width / WIDTH) * 100 + '%',
          height: (height / HEIGHT) * 100 + '%',
          textAlign: item.align || 'center',
          fontWeight: item.bold ? 700 : 400,
          fontSize: Math.max(12, (item.fontSize || 16) * scale),
        }}
        maxLength={item.type ? MAX_NODE_LABEL : MAX_EDGE_LABEL}
        value={item.label}
        onChange={(e) =>
          change(item.type ? e.target.value : e.target.value.replace(/[\r\n]+/g, ' '))
        }
        onKeyDown={keyDown}
        onKeyUp={(e) => e.stopPropagation()}
        onBlur={() => close(false)}
        onDragStart={(e) => e.preventDefault()}
      />
      <span className="sr-only" id={hintId}>
        {t('editHint')}
      </span>
    </>
  )
}

const directions = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

// Pointer events can arrive faster than a frame. Materialize a whole group
// (including route repairs) only when painting it or releasing the pointer.
function groupPreview(drag) {
  const { base, members, item, next } = drag
  drag.preview ??= moveSelection(base, members, item, next.x - item.x, next.y - item.y, false)
  return drag.preview
}

export default function DiagramBoard({
  model,
  boardLayout,
  playing = false,
  selected,
  select,
  commit,
  grid,
  snap,
  remove,
  busy,
  zoom = 1,
  add,
  connect,
  edgeDefaults,
  notify,
  editId,
  setEditId,
  openMenu,
  onGroupChange,
}) {
  const t = useDiagramText()
  const canvas = useRef(null)
  const layer = useRef(null)
  const sceneHost = useRef(null)
  const scene = useRef(null)
  const fallbackFrame = useRef(null)
  const localLayout = useRef(null)
  const layout = boardLayout ?? localLayout
  const lastNode = useRef(null)
  const keyboardGuide = useRef(null)
  const gesture = useRef(null)
  const hovered = useRef()
  const freePort = useRef()
  const redraw = useRef(null)
  const frame = useRef(null)
  const [armed, setArmed] = useState(false)
  const [selection, setSelection] = useState(null)
  const [scale, setScale] = useState(1)
  const help = useId()
  const node = model.nodes.find((n) => n.id === selected)
  const editing =
    model.nodes.find((n) => n.id === editId) || model.edges.find((e) => e.id === editId)
  // The dialog still has a single active item for formatting, editing and deletion.
  // A move selection belongs only to this drawing, never to an undo/import snapshot.
  const group =
    selection?.model === model && selection.primary === selected && !editing && !busy && !playing
      ? selection.ids
      : null
  useLayoutEffect(() => {
    if (selection && !group) setSelection(null)
    onGroupChange?.(group?.size ?? 0)
  }, [selection, group, onGroupChange])

  useLayoutEffect(() => {
    if (model.v !== 2 || typeof CanvasRenderingContext2D !== 'function') return
    const host = sceneHost.current
    let disposed = false
    import('./diagramScene.js')
      .then(({ createDiagramScene }) => {
        if (disposed) return
        scene.current = createDiagramScene(host, () => {
          scene.current = null
        })
        if (layout.current?.preview) layout.current.afterMotion = () => redraw.current?.()
        else redraw.current?.()
      })
      .catch(() => {
        // Offline chunk miss or unavailable extra contexts. Keep native editing.
        if (disposed) return
        scene.current?.destroy()
        scene.current = null
        host.replaceChildren()
      })
    return () => {
      disposed = true
      scene.current?.destroy()
      scene.current = null
    }
  }, [layout, model.v])

  // Transient pointer previews never enter the model or the undo stack.
  useLayoutEffect(() => {
    const board = canvas.current
    const active = gesture.current
    if (
      active &&
      (active.base !== model ||
        busy ||
        editing ||
        ((active.edge?.id ?? active.item?.id) !== selected && !active.pan))
    ) {
      cancel()
    }
    const before = lastNode.current
    lastNode.current = node
    if (playing && !gesture.current) {
      hovered.current = undefined
      freePort.current = undefined
      board.style.cursor = ''
    }
    if (editing || busy || playing || keyboardGuide.current !== node) keyboardGuide.current = null
    redraw.current = (prior) => {
      const drag = gesture.current
      const visible = !drag?.next
        ? model
        : drag.members
          ? groupPreview(drag)
          : replaceItem(model, drag.next)
      const moved =
        drag?.next?.type && !drag.handle ? visible.nodes.find((n) => n.id === drag.item.id) : null
      const bounds = group && selectionBounds(visible.nodes, group)
      const changed = node && prior?.id === node.id && node !== prior
      const sameBox = changed && ['x', 'y', 'w', 'h'].every((key) => prior[key] === node[key])
      const fromShape = sameBox && prior.type !== node.type && !busy ? prior : null
      const oldEdges = layout.current?.edges
      const oldLines =
        oldEdges === visible.edges ||
        (fromShape &&
          oldEdges?.length === visible.edges.length &&
          oldEdges.every((edge, i) => {
            const next = visible.edges[i]
            return edge.id === next.id && edge.from === next.from && edge.to === next.to
          }))
          ? (layout.current.preview ?? layout.current.lines)
          : null
      layout.current?.stop?.()
      layout.current = drawDiagram(board, visible, {
        scene: scene.current,
        group,
        bounds,
        layer: playing || group ? null : layer.current,
        previous: oldLines,
        moving: moved?.id ?? (changed && !sameBox && !busy ? node.id : null),
        dragOrigin: moved ? drag.item : null,
        guides: playing ? null : (moved ?? keyboardGuide.current),
        fromShape,
        grid,
        selected: playing ? undefined : selected,
        hovered: playing ? undefined : hovered.current,
        freePort: playing ? undefined : freePort.current,
        link: drag?.link || null,
        scale,
        dark: Boolean(board.closest('.dark')),
      })
      if (bounds && fallbackFrame.current && !scene.current) {
        const dx = moved ? moved.x - drag.item.x : 0
        const dy = moved ? moved.y - drag.item.y : 0
        fallbackFrame.current.setAttribute('transform', `translate(${dx} ${dy})`)
      }
    }
    redraw.current(before)
    if (keyboardGuide.current) {
      const timer = window.setTimeout(() => {
        if (!keyboardGuide.current) return
        keyboardGuide.current = null
        redraw.current?.()
      }, 600)
      return () => window.clearTimeout(timer)
    }
  }, [model, selected, node, grid, busy, editing, playing, scale, zoom, layout, group])

  useLayoutEffect(() => {
    const board = canvas.current
    const resize = () => setScale(board.getBoundingClientRect().width / WIDTH || 1)
    resize()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    observer?.observe(board)
    const theme = new MutationObserver(() => redraw.current?.())
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-palette'],
    })
    return () => {
      observer?.disconnect()
      theme.disconnect()
      layout.current?.stop?.()
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [zoom, layout])

  function schedule() {
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      // Salt imleç geçişi, bırakılan dirseği veya şekil dönüşümünü yarıda kesmesin.
      if (!gesture.current && layout.current?.preview) {
        layout.current.afterMotion = () => redraw.current?.()
        return
      }
      redraw.current?.()
    })
  }

  function cancel(redrawNow = true) {
    keyboardGuide.current = null
    const pointer = gesture.current?.pointer
    gesture.current = null
    const board = canvas.current
    if (pointer != null && board?.hasPointerCapture?.(pointer)) board.releasePointerCapture(pointer)
    if (board) board.style.cursor = ''
    hovered.current = undefined
    freePort.current = undefined
    setArmed(false)
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    if (redrawNow) redraw.current?.()
  }

  function hitAt({ x, y, scale }) {
    if (playing) return hitItem(model, undefined, layout.current, x, y, { scale })
    return hitItem(model, selected, layout.current, x, y, { hovered: hovered.current, scale })
  }

  function selectShapes(ids, primary) {
    setSelection(ids.size > 1 ? { model, primary, ids } : null)
    select(primary)
  }

  function commitGroup(next, ids, primary) {
    if (next === model) return
    setSelection({ model: next, primary, ids })
    commit(next, primary, null)
  }

  function begin(event) {
    if (busy || event.button !== 0 || gesture.current?.pointer != null) return
    if (keyboardGuide.current) cancel()
    const board = event.currentTarget
    board.focus({ preventScroll: true })
    notify('')
    const point = position(event)
    const pending = gesture.current
    if (pending) {
      pending.pointer = event.pointerId
      pending.second = true
      pending.link = linkAt(model, pending, point, edgeDefaults?.route)
    } else {
      const hit = hitAt(point)
      const viewport = board.closest('.diagram-viewport')
      if (!hit && zoom > 1 && viewport) {
        gesture.current = {
          base: model,
          pan: viewport,
          clientX: event.clientX,
          clientY: event.clientY,
          left: viewport.scrollLeft,
          top: viewport.scrollTop,
          pointer: event.pointerId,
        }
        board.setPointerCapture?.(event.pointerId)
        board.style.cursor = 'grabbing'
        return
      }
      const body = hit && !hit.port && !hit.resize && model.nodes.find((n) => n.id === hit.id)
      let members = body && group?.has(body.id) ? group : null
      if (body && event.shiftKey) {
        const ids = new Set(group ?? (node ? [node.id] : []))
        if (ids.delete(body.id)) {
          selectShapes(ids, [...ids].at(-1))
          return
        }
        ids.add(body.id)
        if (ids.size > 1) members = ids
      }
      if (members) selectShapes(members, hit.id)
      else {
        setSelection(null)
        select(hit?.id)
      }
      if (hit?.segment != null) {
        const edge = model.edges.find((e) => e.id === hit.id)
        if (!edge) return
        gesture.current = {
          base: model,
          edge,
          segment: hit.segment,
          axis: hit.axis,
          scale: point.scale,
          clientX: event.clientX,
          clientY: event.clientY,
          pointer: event.pointerId,
          touch: event.pointerType === 'touch',
        }
        board.setPointerCapture?.(event.pointerId)
        board.style.cursor = hit.axis === 'x' ? 'ew-resize' : 'ns-resize'
        return
      }
      const edge = hit?.endpoint ? model.edges.find((e) => e.id === hit.id) : null
      const anchor = hit?.endpoint === 'from' ? 'to' : 'from'
      const item = model.nodes.find((n) => n.id === (edge ? edge[anchor] : hit?.id))
      if (!item) {
        hovered.current = undefined
        schedule()
        return
      }
      gesture.current = {
        base: model,
        item,
        members,
        clientX: event.clientX,
        clientY: event.clientY,
        pointer: event.pointerId,
        touch: event.pointerType === 'touch',
        edge,
        endpoint: hit.endpoint,
        port: edge ? (edge[anchor + 'Port'] ?? portToward(item, point)) : hit.port,
        at: edge ? edge[anchor + 'At'] : hit.at,
        handle: hit.resize ? hit.handle || 'se' : null,
      }
    }
    board.setPointerCapture?.(event.pointerId)
    board.style.cursor = gesture.current.port
      ? 'crosshair'
      : gesture.current.handle
        ? resizeCursor(gesture.current.handle)
        : 'grabbing'
  }

  function resizeCursor(handle) {
    return handle === 'ne' || handle === 'sw' ? 'nesw-resize' : 'nwse-resize'
  }

  function move(event, finish = false) {
    if (busy) return
    const drag = gesture.current
    const point = position(event)
    if (!drag) {
      if (finish || playing || event.pointerType === 'touch') return
      const hit = hitAt(point)
      const id = hit?.id
      event.currentTarget.style.cursor =
        hit?.segment != null
          ? hit.axis === 'x'
            ? 'ew-resize'
            : 'ns-resize'
          : hit?.endpoint || hit?.port
            ? 'crosshair'
            : hit?.resize
              ? resizeCursor(hit.handle)
              : id && model.nodes.some((n) => n.id === id)
                ? 'grab'
                : hit
                  ? 'pointer'
                  : 'default'
      if (hovered.current !== id || freePort.current || hit?.at !== undefined) {
        freePort.current = hit?.at !== undefined ? hit : undefined
        hovered.current = id
        schedule()
      }
      return
    }
    if (drag.pointer !== null && drag.pointer !== event.pointerId) return
    if (finish && drag.pointer === null) return
    // Measure the gesture in screen pixels even when zoomed.
    const px = event.clientX - drag.clientX
    const py = event.clientY - drag.clientY
    if (Math.hypot(px, py) >= (drag.touch ? 7 : 3)) drag.moved = true
    if (drag.segment != null) {
      const movement = (drag.axis === 'x' ? px : py) / drag.scale
      const step = snap && !event.altKey ? GRID : 1
      const delta = Math.round(movement / step) * step
      // Recompute against the original route, not the last preview. New bends
      // must not change the identity of the leg held by the pointer.
      if (drag.moved && drag.delta !== delta) {
        drag.delta = delta
        drag.next = delta ? dragSegment(drag.base, drag.edge, drag.segment, delta) : null
      }
      if (!finish) return schedule()
      cancel()
      if (drag.next && drag.next !== drag.edge)
        commit(replaceItem(model, drag.next), drag.edge.id, null)
      return
    }
    if (drag.pan) {
      if (drag.moved) {
        drag.pan.scrollLeft = drag.left - px
        drag.pan.scrollTop = drag.top - py
      }
      if (finish) {
        cancel()
        if (!drag.moved) select(undefined)
      }
      return
    }
    if (drag.port) {
      if (drag.edge && !drag.moved) {
        if (finish) cancel()
        return
      }
      const link = linkAt(model, drag, point, edgeDefaults?.route)
      drag.link = link
      hovered.current = link.to
      if (!finish) return schedule()
      if (!drag.second && !drag.moved) {
        // A released port remains armed. Native lostpointercapture follows pointerup.
        drag.pointer = null
        setArmed(true)
        schedule()
        return
      }
      cancel()
      if (link.to !== undefined) completeLink(connect, drag, link)
      else if (drag.edge) notify('keptLink')
      else if (drag.second && !nodeAt(model, point.x, point.y)) select(undefined)
      else notify('invalidTarget')
      return
    }
    if (drag.moved) {
      const dx = px / point.scale
      const dy = py / point.scale
      const next = drag.handle
        ? resizeNode(drag.item, drag.handle, dx, dy, snap)
        : transformNode(drag.item, dx, dy, false, snap)
      // A pointer may move many times within the same snapped cell.
      if (drag.next && ['x', 'y', 'w', 'h'].every((k) => drag.next[k] === next[k])) {
        if (!finish) return
      } else {
        drag.next = next
        drag.preview = null
      }
    }
    if (!finish) return schedule()
    const next = drag.next
    if (next && ['x', 'y', 'w', 'h'].some((key) => next[key] !== drag.item[key])) {
      const updated = drag.members ? groupPreview(drag) : replaceItem(model, next)
      if (updated === model) return cancel()
      cancel(false)
      if (drag.members) commitGroup(updated, drag.members, next.id)
      else commit(updated, next.id, null)
    } else cancel()
  }

  function contextMenu(event, keyboard = false) {
    if (!openMenu || busy || event.defaultPrevented || (!keyboard && event.shiftKey)) return
    event.preventDefault()
    event.stopPropagation()
    const board = event.currentTarget
    const point = position(event)
    const hit = keyboard ? selected : hitAt(point)?.id
    let x = point.x,
      y = point.y,
      clientX = event.clientX,
      clientY = event.clientY
    if (keyboard) {
      const rect = board.getBoundingClientRect()
      const view = board.closest('.diagram-viewport')?.getBoundingClientRect() || rect
      const edge = model.edges.find((e) => e.id === selected)
      const label = edge && labelBox(edge, model, layout.current)
      const target = node || label
      x = target ? target.x + target.w / 2 : (view.left + view.width / 2 - rect.left) / point.scale
      y = target ? target.y + target.h / 2 : (view.top + view.height / 2 - rect.top) / point.scale
      clientX = rect.left + x * point.scale
      clientY = rect.top + y * point.scale
    }
    cancel()
    setSelection(null)
    board.focus({ preventScroll: true })
    select(hit)
    openMenu({
      id: hit,
      model,
      anchor: { x: clientX, y: clientY },
      point: { x, y },
      host: board.closest('[role="dialog"]'),
    })
  }

  function keyDown(event) {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      contextMenu(event, true)
      return
    }
    if ((gesture.current || group) && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (!gesture.current) setSelection(null)
      cancel()
      return
    }
    if (busy || editing || event.altKey) return
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 'a' && model.nodes.length) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
        selectShapes(new Set(model.nodes.map((n) => n.id)), node?.id ?? model.nodes[0].id)
      }
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      setSelection(null)
      remove()
    } else if (node && Object.hasOwn(directions, event.key)) {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      const [x, y] = directions[event.key]
      const step = snap ? GRID : 1
      if (group && !event.shiftKey) {
        const next = moveSelection(model, group, node, x * step, y * step, snap)
        if (next !== model) keyboardGuide.current = next.nodes.find((n) => n.id === selected)
        commitGroup(next, group, selected)
        return
      }
      setSelection(null)
      const next = event.shiftKey
        ? resizeNode(node, 'se', x * step, y * step, snap)
        : transformNode(node, x * step, y * step, false, snap)
      if (!event.shiftKey && (next.x !== node.x || next.y !== node.y)) keyboardGuide.current = next
      commit(replaceItem(model, next), node.id, null)
    }
  }

  function doubleClick(event) {
    if (busy) return
    const hit = hitAt(position(event))
    if (!hit || hit.port || hit.endpoint || hit.resize) return
    event.preventDefault()
    cancel()
    setSelection(null)
    select(hit.id)
    setEditId(hit.id)
  }

  function drop(event) {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    const type = event.dataTransfer.getData(PALETTE)
    if (!SHAPES.includes(type)) return
    const { x, y } = position(event)
    cancel()
    event.currentTarget.focus({ preventScroll: true })
    add(type, { x, y })
  }

  function endEdit(focus) {
    setEditId(undefined)
    if (focus) canvas.current?.focus({ preventScroll: true })
  }

  const { dash, ...box } = group ? selectionFrame(selectionBounds(model.nodes, group), scale) : {}
  return (
    <div className="diagram-board" data-selection-count={group?.size ?? (node ? 1 : 0)}>
      <div className="diagram-stage" style={{ width: zoom * 100 + '%' }}>
        <canvas
          ref={canvas}
          width={WIDTH * 2}
          height={HEIGHT * 2}
          tabIndex={busy ? -1 : 0}
          role="group"
          aria-label={t('canvas')}
          aria-keyshortcuts="Shift+F10 ContextMenu Control+A Meta+A"
          aria-describedby={help}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onDragOver={(e) => {
            if (!busy && Array.from(e.dataTransfer.types).includes(PALETTE)) {
              e.preventDefault()
              e.stopPropagation()
              e.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={drop}
          onContextMenu={(e) => contextMenu(e)}
          onDoubleClick={doubleClick}
          onPointerDown={begin}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerLeave={() => {
            if (!gesture.current && !playing) {
              hovered.current = undefined
              freePort.current = undefined
              schedule()
            }
          }}
          onPointerCancel={(e) => {
            if (gesture.current?.pointer === e.pointerId) cancel()
          }}
          onLostPointerCapture={(e) => {
            if (gesture.current?.pointer === e.pointerId) cancel()
          }}
          onBlur={() => {
            if (gesture.current || keyboardGuide.current) cancel()
          }}
          onKeyDown={keyDown}
        />
        <div className="diagram-scene" ref={sceneHost} aria-hidden="true" />
        {group && (
          <svg
            className="diagram-selection"
            aria-hidden="true"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            data-white={model.background === 'white'}
          >
            <rect ref={fallbackFrame} {...box} fill="none" strokeDasharray={dash.join(' ')} />
          </svg>
        )}
        <canvas
          ref={layer}
          className="diagram-motion-layer"
          aria-hidden="true"
          width={WIDTH * 2}
          height={HEIGHT * 2}
        />
        {editing && !busy && (
          <InlineLabel
            key={editing.id}
            item={editing}
            scale={scale}
            box={labelBox(editing, model, layout.current)}
            change={(label) => {
              if (label !== editing.label)
                commit(replaceItem(model, { ...editing, label }), editing.id, 'edit-' + editing.id)
            }}
            close={endEdit}
          />
        )}
        {!model.nodes.length && (
          <div className="diagram-empty">
            <svg
              aria-hidden="true"
              viewBox="0 0 124 40"
              width="124"
              height="40"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="5" width="41" height="30" rx="5" />
              <path d="M51 20h21m-6-6 6 6-6 6" />
              <ellipse cx="101" cy="20" rx="21" ry="15" />
            </svg>
            {t('empty')}
          </div>
        )}
      </div>
      {armed && (
        <div className="diagram-link-hint">
          <span role="status">{t('target')}</span>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={cancel}>
            {t('cancel')}
          </button>
        </div>
      )}
      <p id={help} className="sr-only">
        {t('keys')} {t('groupHint')} {t('linkHint')}
      </p>
    </div>
  )
}
