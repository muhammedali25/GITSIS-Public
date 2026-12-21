import Konva from 'konva/lib/Core.js'
import { Rect } from 'konva/lib/shapes/Rect.js'
import { WIDTH, HEIGHT } from './diagramModel.js'
import { nodePainter } from './diagramCanvas.js'
import { selectionFrame } from './diagramInteraction.js'

const appearance = [
  'type',
  'w',
  'h',
  'label',
  'color',
  'strokeColor',
  'textColor',
  'fontSize',
  'align',
  'bold',
]

// The board owns pointer capture, world coordinates and exact outline hits.
// These two presentation layers need neither a hit bitmap nor a second event path.
function addLayer(stage, name) {
  const layer = new Konva.Layer({ listening: false })
  layer.getCanvas().setPixelRatio(2)
  stage.add(layer)
  layer.getNativeCanvasElement().dataset.diagramLayer = name
  return layer
}

function syncShapes(layer, entries, model, dark, hidden) {
  let dirty = false
  const ids = new Set(model.nodes.map((node) => node.id))
  for (const [id, entry] of entries) {
    if (ids.has(id)) continue
    entry.shape.destroy()
    entries.delete(id)
    dirty = true
  }
  model.nodes.forEach((node, index) => {
    let entry = entries.get(node.id)
    if (!entry) {
      const shape = new Konva.Shape({ listening: false, perfectDrawEnabled: false })
      layer.add(shape)
      entry = { shape }
      entries.set(node.id, entry)
    }
    const { shape, source } = entry
    if (shape.zIndex() !== index) {
      shape.zIndex(index)
      dirty = true
    }
    const visible = node !== hidden
    if (shape.visible() !== visible) {
      shape.visible(visible)
      dirty = true
    }
    if (source === node && entry.dark === dark) return
    if (!source || entry.dark !== dark || appearance.some((key) => source[key] !== node[key])) {
      shape.size({ width: node.w, height: node.h })
      shape.sceneFunc(nodePainter(node, dark))
    }
    shape.position({ x: node.x, y: node.y })
    entry.source = node
    entry.dark = dark
    dirty = true
  })
  if (dirty) layer.draw()
}

// Selection and free-port hover usually leave the underlying routes untouched.
// Obstacles affect automatic routing, so any geometry change with edges invalidates it.
function backgroundKey(model, options, dark) {
  const { grid, selected, hovered, link } = options
  if (!model.edges.length) return [grid, dark]
  const edgeId = (id) => model.edges.find((edge) => edge.id === id)?.id
  return [grid, dark, model, edgeId(selected), edgeId(hovered), link?.replacing]
}

export function createDiagramScene(host, onFailure) {
  const stage = new Konva.Stage({ container: host, width: WIDTH, height: HEIGHT, listening: false })
  const entries = new Map()
  let base
  let last
  let disposed = false
  function destroy() {
    if (disposed) return
    disposed = true
    delete host.dataset.renderer
    base = null
    last = null
    entries.clear()
    stage.destroy()
  }
  try {
    const shapes = addLayer(stage, 'shapes')
    const overlay = addLayer(stage, 'controls')
    const frame = new Rect({ listening: false, visible: false })
    const tools = new Konva.Shape({ listening: false, perfectDrawEnabled: false })
    overlay.add(frame, tools)
    return {
      destroy,
      background(model, options, dark) {
        if (!base || options.fromShape || (options.moving && model.edges.length)) return
        const key = backgroundKey(model, options, dark)
        if (key.length === base.key.length && key.every((value, i) => value === base.key[i]))
          return base.layout
      },
      paint({ model, options, dark, layout, transition, tools: drawTools, focus }) {
        if (disposed) return false
        try {
          // The motion layer temporarily owns a shape during a type change.
          const hidden = transition?.target
          if (last?.nodes !== model.nodes || last.dark !== dark || last.hidden !== hidden) {
            syncShapes(shapes, entries, model, dark, hidden)
            last = { nodes: model.nodes, dark, hidden }
          }
          if (options.bounds) {
            const attrs = selectionFrame(options.bounds, options.scale)
            frame.setAttrs({ ...attrs, stroke: focus })
          }
          frame.visible(Boolean(options.bounds))
          tools.sceneFunc(drawTools)
          // Already coalesced by DiagramBoard. Flush in sync with the route bitmap.
          overlay.draw()
          if (!host.dataset.renderer) host.dataset.renderer = 'konva'
          base = transition ? null : { key: backgroundKey(model, options, dark), layout }
          return true
        } catch {
          destroy()
          onFailure?.()
          return false
        }
      },
    }
  } catch (error) {
    destroy()
    throw error
  }
}
