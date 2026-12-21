import { useId, useState } from 'react'
import { SHAPES, COLORS, FILL_COLORS, MAX_EDGES, alignNode, reverseEdge } from './diagramModel.js'
import { colorTheme } from './diagramCanvas.js'
import { useDiagramText } from './useDiagramText.js'
import './diagram.css'

const glyphs = {
  box: 'M2 5H22V19H2Z',
  rounded: 'M7 5H17Q22 5 22 10V14Q22 19 17 19H7Q2 19 2 14V10Q2 5 7 5Z',
  ellipse: 'M2 12a10 7 0 1 0 20 0a10 7 0 1 0-20 0',
  diamond: 'M12 3L22 12L12 21L2 12Z',
  parallelogram: 'M6 5H22L18 19H2Z',
  cylinder: 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 6V18a8 3 0 0 0 16 0V6',
  document: 'M3 4H21V18C15 13 9 24 3 19Z',
  process: 'M2 5H22V19H2ZM5 5V19M19 5V19',
  hexagon: 'M6 5H18L22 12L18 19H6L2 12Z',
  trapezoid: 'M2 5H22L18 19H6Z',
  delay: 'M3 5H14a7 7 0 0 1 0 14H3Z',
  circle: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0',
  note: 'M4 3H15L20 8V21H4ZM15 3V8H20M8 12H16M8 16H13',
  text: 'M4 7V4H20V7M12 4V20M8 20H16',
  playFlow: 'M6 4L20 12L6 20Z',
  stopFlow: 'M5 5H19V19H5Z',
  undo: 'm8 4-5 5 5 5M3 9h12a5.5 5.5 0 0 1 0 11h-4',
  redo: 'm16 4 5 5-5 5m5-5H9a5.5 5.5 0 0 0 0 11h4',
  whitePage: 'M4 4h16v16H4z M4 20L20 4 M4 14L14 4 M10 20L20 10',
  grid: 'M8 3v18m8-18v18M3 8h18M3 16h18',
  snap: 'm4 10 6-6 3 3-6 6a3 3 0 0 0 4 4l6-6 3 3-6 6A7.1 7.1 0 0 1 4 10Zm3-3 3 3m4 4 3 3',
  row: 'M2 12h3m5 0h4m5 0h3M5 4h5v16H5zM14 7h5v10h-5z',
  column: 'M12 2v3m0 5v4m0 5v3M4 5h16v5H4zM7 14h10v5H7z',
  zoomIn: 'M5 12H19M12 5V19',
  zoomOut: 'M5 12H19',
  copy: 'M8 8H21V21H8ZM4 16H3V3H16V4',
  visioImport: 'M4 14V4H14L20 10V20H13M14 4V10H20M2 17H12M8 13L12 17L8 21',
  remove: 'M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
  front: 'M3 3H15V15H3ZM19 9H21V21H9V19M9 12V6M6 9L9 6L12 9',
  back: 'M3 3H15V15H3ZM19 9H21V21H9V19M9 6V12M6 9L9 12L12 9',
  shortcuts:
    'M2 5H22V19H2ZM6 9h.5M10 9h.5M14 9h.5M18 9h.5M6 12h.5M10 12h.5M14 12h.5M18 12h.5M8 15H16',
  write: 'M4 4V8M4 4H16V8M10 4V15M7 19H3M21 11L18 8L10 16L9 20L13 19Z',
  left: 'M4 5H20M4 10H14M4 15H20M4 20H12',
  center: 'M4 5H20M7 10H17M4 15H20M8 20H16',
  right: 'M4 5H20M10 10H20M4 15H20M12 20H20',
  bold: 'M7 12H13a4 4 0 0 0 0-8H7V20H14a4 4 0 0 0 0-8H7',
  addArrow: 'M2 12H21M15 6L21 12L15 18',
  links: 'M3 5H9V11H3ZM15 13H21V19H15ZM9 8H18V13',
  dashed: 'M2 12H6M10 12H14M18 12H22',
  reverse: 'M3 8H21L17 4M21 16H3L7 20',
  resetPath: 'M3 5H11V19H21M17 15L21 19L17 23M20 4H16V8M16 4L21 9',
}

export function Action({ name, children, ...props }) {
  const t = useDiagramText()
  return (
    <button
      type="button"
      className="diagram-action"
      aria-label={t(name)}
      title={t(name)}
      {...props}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth={name === 'bold' ? 3 : 1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={glyphs[name]} />
      </svg>
      {children}
    </button>
  )
}

const MIN_WIDTH_PX = 48
const MAX_WIDTH_PX = 1600

export function clampWidth(value) {
  return Math.max(MIN_WIDTH_PX, Math.min(MAX_WIDTH_PX, Math.round(value)))
}

export function WidthControl({ width, bounds, onChange }) {
  const t = useDiagramText()
  const hint = useId()
  const [draft, setDraft] = useState(null)
  const height = bounds?.width > 0 ? Math.round((width * bounds.height) / bounds.width) : 0
  const description = height ? t('autoHeight') + ' ' + height + ' px' : t('autoHeight')
  const limits = { min: MIN_WIDTH_PX, max: MAX_WIDTH_PX, step: 1 }

  function typeWidth(event) {
    const { value, valueAsNumber } = event.currentTarget
    // Allow partial numbers without writing invalid widths to the image.
    const previous = draft?.previous ?? width
    setDraft({ value, previous })
    if (Number.isFinite(valueAsNumber)) onChange(clampWidth(valueAsNumber))
  }

  function finish(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && draft) {
      event.preventDefault()
      event.stopPropagation()
      onChange(draft.previous)
      setDraft(null)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.blur()
    }
  }

  return (
    <div className="diagram-width" contentEditable={false}>
      <label className="diagram-width-slider">
        {t('width')}
        <input
          type="range"
          {...limits}
          aria-valuetext={width + ' px'}
          aria-describedby={hint}
          value={width}
          onChange={(e) => {
            setDraft(null)
            onChange(clampWidth(e.currentTarget.valueAsNumber))
          }}
        />
      </label>
      <label className="diagram-width-value" title={description}>
        <input
          type="number"
          inputMode="numeric"
          {...limits}
          aria-label={t('widthPx')}
          aria-describedby={hint}
          value={draft?.value ?? width}
          onChange={typeWidth}
          onKeyDown={finish}
          onBlur={() => setDraft(null)}
        />
        <span aria-hidden="true">px</span>
      </label>
      <span className="sr-only" id={hint}>
        {description}
      </span>
    </div>
  )
}

export function Stencils({ add, full }) {
  const t = useDiagramText()
  return (
    <div role="group" aria-label={t('shapes')} className="diagram-stencils">
      <span>{t('shapes')}</span>
      {SHAPES.map((type) => (
        <Action
          name={type}
          key={type}
          disabled={full}
          data-testid={'diagram-' + type}
          draggable={!full}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'copy'
            e.dataTransfer.setData('application/x-gitsis-shape', type)
            e.stopPropagation()
          }}
          onClick={() => add(type)}
        />
      ))}
      <small>{t('dragHint')}</small>
    </div>
  )
}

function Swatches({ item, update }) {
  const t = useDiagramText()
  const text = item.type === 'text'
  const fill = Boolean(item.type) && !text
  const key = text ? 'textColor' : 'color'
  const selected = item[key] ?? (item.type ? undefined : 'slate')
  return (
    <div
      className="diagram-swatches"
      role="group"
      aria-label={t(fill ? 'fillColor' : text ? 'textColor' : 'colors')}
    >
      {fill && (
        <button
          type="button"
          className="diagram-no-fill"
          title={t('transparent')}
          aria-label={t('transparent')}
          aria-pressed={!selected}
          onClick={() => {
            if (!selected) return
            const next = { ...item }
            delete next.color
            update(next)
          }}
        />
      )}
      {(fill ? FILL_COLORS : COLORS).map((token) => (
        <button
          key={token}
          type="button"
          title={t(token)}
          aria-label={t(token)}
          aria-pressed={selected === token}
          data-color={token}
          style={{
            '--swatch': token === 'white' ? '#fff' : colorTheme(token).stroke,
            '--swatch-dark': token === 'white' ? '#fff' : colorTheme(token, true).stroke,
          }}
          onClick={() => update({ ...item, [key]: token })}
        />
      ))}
    </div>
  )
}

function ShapeStyle({ node, update }) {
  const t = useDiagramText()
  return (
    <>
      <select
        aria-label={t('fontSize')}
        title={t('fontSize')}
        value={node.fontSize ?? 16}
        onChange={(e) => update({ ...node, fontSize: Number(e.target.value) })}
      >
        {Array.from({ length: 23 }, (_, i) => i + 10).map((size) => (
          <option key={size}>{size}</option>
        ))}
      </select>
      <Action
        name="bold"
        aria-pressed={Boolean(node.bold)}
        onClick={() => update({ ...node, bold: !node.bold })}
      />
      {['left', 'center', 'right'].map((align) => (
        <Action
          key={align}
          name={align}
          aria-pressed={(node.align || 'center') === align}
          onClick={() => update({ ...node, align })}
        />
      ))}
      {node.type === 'text' ? (
        <button
          type="button"
          className="diagram-action"
          aria-pressed={!node.textColor}
          title={t('textColor')}
          onClick={() => {
            const next = { ...node }
            delete next.textColor
            update(next)
          }}
        >
          {t('auto')}
        </button>
      ) : (
        <select
          aria-label={t('textColor')}
          title={t('textColor')}
          value={node.textColor || ''}
          onChange={(e) => {
            const next = { ...node }
            if (e.target.value) next.textColor = e.target.value
            else delete next.textColor
            update(next)
          }}
        >
          <option value="">
            {t('textColor')} · {t('auto')}
          </option>
          {COLORS.map((color) => (
            <option value={color} key={color}>
              {t(color)}
            </option>
          ))}
        </select>
      )}
    </>
  )
}

export function reroute(edge, route = 'elbow') {
  const next = { ...edge, route }
  delete next.bends
  return next
}

function EdgeStyle({ edge, update, model }) {
  const t = useDiagramText()
  const reverseExists = model.edges.some((e) => e.from === edge.to && e.to === edge.from)
  function reverse() {
    update(reverseEdge(edge))
  }
  return (
    <>
      <select
        aria-label={t('route')}
        title={t('route')}
        value={edge.route || 'elbow'}
        onChange={(e) => update(reroute(edge, e.target.value))}
      >
        {['elbow', 'straight'].map((value) => (
          <option key={value} value={value}>
            {t(value)}
          </option>
        ))}
      </select>
      <select
        aria-label={t('arrowhead')}
        title={t('arrowhead')}
        value={edge.end || 'end'}
        onChange={(e) => update({ ...edge, end: e.target.value })}
      >
        {['end', 'both', 'none'].map((value) => (
          <option value={value} key={value}>
            {t(value)}
          </option>
        ))}
      </select>
      <select
        aria-label={t('weight')}
        title={t('weight')}
        value={edge.weight || 2}
        onChange={(e) => update({ ...edge, weight: Number(e.target.value) })}
      >
        {[1, 2, 3, 4].map((value) => (
          <option key={value} value={value}>
            {value} px
          </option>
        ))}
      </select>
      <Action
        name="dashed"
        aria-pressed={Boolean(edge.dashed)}
        onClick={() => update({ ...edge, dashed: !edge.dashed })}
      />
      <Action
        name="reverse"
        title={t(reverseExists ? 'duplicate' : 'reverse')}
        disabled={reverseExists}
        onClick={reverse}
      />
      <Action
        name="resetPath"
        disabled={!edge.bends?.length}
        onClick={() => update(reroute(edge))}
      />
    </>
  )
}

export function itemName(item, t) {
  const label = item.label.trim().replace(/\s+/g, ' ')
  return item.type
    ? (label || t(item.type)) + ' · #' + item.id
    : (label || t('arrow')) + ' · #' + item.from + ' → #' + item.to
}

export function FormatStrip({ item, model, update, connect, layer, edit }) {
  const t = useDiagramText()
  const [linkMode, setLinkMode] = useState(false)
  const [target, setTarget] = useState()
  const others = model.nodes.filter((n) => n !== item)
  const destination = others.find((n) => n.id === target) || others[0]
  const exists = model.edges.some((e) => e.from === item.id && e.to === destination?.id)
  const offerLinks = item.type && destination
  return (
    <div role="region" aria-label={t('properties')} className="diagram-strip">
      {offerLinks && (
        <Action name="links" aria-pressed={linkMode} onClick={() => setLinkMode(!linkMode)} />
      )}
      {linkMode && offerLinks ? (
        <>
          <span>{t('target')}</span>
          <select
            aria-label={t('target')}
            value={destination.id}
            onChange={(e) => setTarget(Number(e.target.value))}
          >
            {others.map((n) => (
              <option key={n.id} value={n.id}>
                {itemName(n, t)}
              </option>
            ))}
          </select>
          <Action
            name="addArrow"
            disabled={exists || model.edges.length >= MAX_EDGES}
            onClick={() => connect(item.id, destination.id)}
          >
            {t('addArrow')}
          </Action>
          <Action name="row" onClick={() => update(alignNode(item, destination, 'y'))} />
          <Action name="column" onClick={() => update(alignNode(item, destination, 'x'))} />
          {exists && <span>{t('duplicate')}</span>}
        </>
      ) : (
        <>
          <Action name="write" onClick={edit}>
            {t('label')}
          </Action>
          {item.type && (
            <select
              aria-label={t('shapeType')}
              title={t('shapeType')}
              value={item.type}
              onChange={(event) => update({ ...item, type: event.target.value })}
            >
              {SHAPES.map((type) => (
                <option key={type} value={type}>
                  {t(type)}
                </option>
              ))}
            </select>
          )}
          <Swatches item={item} update={update} />
          {item.type ? (
            <ShapeStyle node={item} update={update} />
          ) : (
            <EdgeStyle edge={item} update={update} model={model} />
          )}
          {item.type && others.length > 0 && (
            <div className="diagram-group diagram-layers">
              <Action
                name="front"
                disabled={model.nodes.at(-1) === item}
                onClick={() => layer(true)}
              />
              <Action name="back" disabled={model.nodes[0] === item} onClick={() => layer(false)} />
            </div>
          )}
        </>
      )}
    </div>
  )
}
