import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Modal from '../Modal.jsx'
import { actionTarget } from '../../ui/ContextActions.jsx'
import DiagramBoard from './DiagramBoard.jsx'
import DiagramPlayback from './DiagramPlayback.jsx'
import { planFlow } from './diagramFlow.js'
import { changeShape } from './diagramInteraction.js'
import { beginDiagramSave, expandDiagram } from './diagramTransfer.js'
import DiagramMenu from './DiagramMenu.jsx'
import VisioImport from './VisioImport.jsx'
import { Action, Stencils, FormatStrip, itemName } from './DiagramControls.jsx'
import { useDiagramText } from './useDiagramText.js'
import {
  GRID,
  WIDTH,
  HEIGHT,
  MAX_NODES,
  MAX_EDGES,
  MAX_EDGE_LABEL,
  MAX_NODE_LABEL,
  upgradeDiagram,
  encodeDiagram,
  linesOf,
  newNode,
  nextId,
  removeItem,
  replaceItem,
  validLabel,
  transformNode,
} from './diagramModel.js'
import { starterDiagram } from './diagramStarters.js'
import { windowTitle } from '../../../utils/uiHeading.js'
import { formatPercent } from '../../../utils/percent.js'
import './diagram.css'
import './diagramMotion.css'

const edgeDefaults = { route: 'elbow', end: 'end' }

function automaticAlt(model, t) {
  const text = [t('diagram'), ...model.nodes.map((n) => n.label || t(n.type))].join(' · ')
  return Array.from(text.replace(/\s+/g, ' ')).slice(0, 150).join('')
}

function validation(model, source) {
  if (
    model.nodes.some((n) => !validLabel(n.label, MAX_NODE_LABEL)) ||
    model.edges.some((e) => !validLabel(e.label, MAX_EDGE_LABEL))
  )
    return 'invalidLabel'
  if (model.nodes.length && !source) return 'limit'
  return linesOf(model).includes(null) ? 'overlap' : ''
}

export default function DiagramDialog({
  initial,
  editing,
  originalImage,
  initialAlt = '',
  initialFile = null,
  onSave,
  onClose,
}) {
  const t = useDiagramText()
  const [original] = useState(() => upgradeDiagram(initial))
  const [model, setModel] = useState(original)
  const [selected, setSelected] = useState(original.nodes[0]?.id)
  const [groupCount, setGroupCount] = useState(0)
  const [editId, setEditing] = useState()
  const [alt, setAlt] = useState(() => (initialAlt === automaticAlt(original, t) ? '' : initialAlt))
  const originalAlt = useRef(alt)
  const [grid, setGrid] = useState(true)
  const [snap, setSnap] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [showKeys, setShowKeys] = useState(false)
  const [flow, setFlow] = useState(null)
  const stopFlow = useCallback(() => setFlow(null), [])
  const [menu, setMenu] = useState(null)
  const [deletion, setDeletion] = useState(null)
  const [visioFile, setVisioFile] = useState(initialFile)
  const filePicker = useRef(null)
  const returnToCanvas = useRef(false)
  const keysId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const undo = useRef([])
  const redo = useRef([])
  const typing = useRef(null)
  const viewport = useRef(null)
  const boardLayout = useRef(null)
  const items = [...model.nodes, ...model.edges]
  const item = items.find((n) => n.id === selected)
  const full = model.nodes.length >= MAX_NODES
  const source = useMemo(() => encodeDiagram(model), [model])
  const warning = useMemo(() => validation(model, source), [model, source])
  const dirty = busy || model !== original || alt !== originalAlt.current

  function toggleFlow() {
    if (flow) return stopFlow()
    const stage = viewport.current?.querySelector('.diagram-stage')
    if (!stage || busy) return
    const { lines, labels } = boardLayout.current ?? {}
    const plan = planFlow(model, lines)
    if (!plan.steps.length) return
    const gaps = labels?.filter(Boolean).map(({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h-${w}Z`)
    setFlow({ ...plan, stage, gaps: gaps?.join(' '), white: model.background === 'white' })
  }

  // Recenter only when explicitly zooming or choosing an item from the list.
  const anchor = useRef()
  function centerOn(node) {
    const view = viewport.current
    const stage = view?.querySelector('.diagram-stage')
    if (!stage || !view) return
    const x = node?.type ? (node.x + node.w / 2) / WIDTH : 0.5
    const y = node?.type ? (node.y + node.h / 2) / HEIGHT : 0.5
    view.scrollLeft = stage.offsetWidth * x - view.clientWidth / 2
    view.scrollTop = stage.offsetHeight * y - view.clientHeight / 2
  }
  useLayoutEffect(() => {
    centerOn(anchor.current)
  }, [zoom, visioFile])
  useLayoutEffect(() => {
    if (editing) return expandDiagram(viewport.current, initial, originalImage)
  }, [editing, initial, originalImage])
  useLayoutEffect(() => {
    if (!visioFile && returnToCanvas.current) {
      returnToCanvas.current = false
      focusCanvas()
    }
  }, [visioFile])
  function zoomTo(value) {
    anchor.current = item
    setZoom(value)
  }
  function focusCanvas() {
    viewport.current?.querySelector('canvas')?.focus({ preventScroll: true })
  }
  function setEditId(id) {
    typing.current = null
    setEditing(id)
  }
  function select(id) {
    stopFlow()
    if (editId !== id) setEditId(undefined)
    setSelected(id)
    setError('')
  }
  function commit(next, id, group = null, replaceDrawing = false) {
    if (busy || JSON.stringify(next) === JSON.stringify(model)) return
    stopFlow()
    if (!group || typing.current !== group) {
      undo.current.push(replaceDrawing ? { model, selected, alt } : { model, selected })
      if (undo.current.length > 80) undo.current.shift()
    }
    if (replaceDrawing) setAlt('')
    if (!group) setEditing(undefined)
    typing.current = group
    redo.current = []
    setError('')
    setModel(next)
    setSelected(id)
  }
  function travel(from, to) {
    if (!from.length || busy) return
    stopFlow()
    const entry = from.pop()
    if ('alt' in entry) {
      to.push({ model, selected, alt })
      setAlt(entry.alt)
    } else to.push({ model, selected })
    setEditId(undefined)
    setModel(entry.model)
    setSelected(entry.selected)
    setError('')
    focusCanvas()
  }
  function insertNode(shape) {
    commit({ ...model, nodes: [...model.nodes, shape] }, shape.id)
    focusCanvas()
    if (zoom > 1) centerOn(shape)
  }
  function add(type, point) {
    if (full) return setError('limit')
    let shape = newNode(model, type, t(type), point)
    if (point && snap) {
      const x = Math.round(shape.x / GRID) * GRID
      const y = Math.round(shape.y / GRID) * GRID
      shape = transformNode(shape, x - shape.x, y - shape.y, false, true)
    }
    insertNode(shape)
    if (type === 'text' || type === 'note') setEditId(shape.id)
  }
  function duplicate() {
    if (!item?.type || full) return
    const move = transformNode(
      item,
      item.x + item.w + 30 <= WIDTH ? 20 : -20,
      item.y + item.h + 30 <= HEIGHT ? 20 : -20,
      false,
      snap,
    )
    insertNode({ ...move, id: nextId(model) })
  }
  function connect(from, to, fromPort, toPort, { fromAt, toAt, edge } = {}) {
    if (!from || !to || from === to) return setError('invalidTarget')
    if (model.edges.some((e) => e.id !== edge?.id && e.from === from && e.to === to))
      return setError('duplicate')
    if (!edge && model.edges.length >= MAX_EDGES) return setError('limit')
    const arrow = edge
      ? { ...edge, from, to }
      : { id: nextId(model), from, to, label: '', ...edgeDefaults }
    delete arrow.fromAt
    delete arrow.toAt
    if (fromPort) arrow.fromPort = fromPort
    if (toPort) arrow.toPort = toPort
    if (fromAt !== undefined) arrow.fromAt = fromAt
    if (toAt !== undefined) arrow.toAt = toAt
    commit(
      edge ? replaceItem(model, arrow) : { ...model, edges: [...model.edges, arrow] },
      arrow.id,
    )
    focusCanvas()
  }
  function layer(front) {
    const rest = model.nodes.filter((node) => node !== item)
    commit({ ...model, nodes: front ? [...rest, item] : [item, ...rest] }, selected)
  }
  function update(next) {
    if (item?.type && next.type && item.type !== next.type) {
      commit(changeShape(model, item, next.type), item.id)
      return
    }
    commit(replaceItem(model, next), next.id)
  }
  function remove() {
    if (!item || busy) return
    const affected = model.edges.filter((edge) => edge.from === selected || edge.to === selected)
    if (affected.length) {
      setDeletion({ item, model, affected })
      return
    }
    deleteSelection()
  }
  function deleteSelection() {
    setDeletion(null)
    if (deletion && (item !== deletion.item || model !== deletion.model)) return
    const next = removeItem(model, selected)
    commit(next, undefined)
    focusCanvas()
  }
  function shortcut(event) {
    if (event.key === 'Tab' || deletion) return
    event.stopPropagation()
    if (event.defaultPrevented || event.nativeEvent.isComposing || busy) return
    const hotkey = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (hotkey && key === 's') {
      event.preventDefault()
      return
    }
    if (event.key === 'Escape') {
      if (flow) stopFlow()
      else if (showKeys) setShowKeys(false)
      else if (!dirty) onClose()
      return
    }
    if (event.target.matches('input, textarea')) {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT') event.preventDefault()
      return
    }
    if (hotkey && (key === 'z' || key === 'y')) {
      event.preventDefault()
      if (key === 'y' || event.shiftKey) travel(redo.current, undo.current)
      else travel(undo.current, redo.current)
    } else if (hotkey && key === 'd') {
      event.preventDefault()
      duplicate()
    } else if (event.key === 'F2' && item) {
      event.preventDefault()
      stopFlow()
      setEditId(item.id)
    }
  }
  function chooseVisio(files) {
    if (!files?.length || busy) return
    stopFlow()
    if (files.length !== 1 || !/\.vsdx$/i.test(files[0].name)) {
      setError('visioFile')
      return
    }
    setMenu(null)
    setShowKeys(false)
    setEditId(undefined)
    setError('')
    setVisioFile(files[0])
  }
  function finishImport(next) {
    if (next) {
      commit(next, next.nodes[0]?.id, null, true)
      zoomTo(1)
    } else if (initialFile && visioFile === initialFile && !dirty) {
      onClose()
      return
    }
    returnToCanvas.current = true
    setVisioFile(null)
  }
  function handlePaste(e) {
    if (e.target.matches('input,textarea')) return
    const files = e.clipboardData?.files
    if (!files?.length) return
    e.preventDefault()
    e.stopPropagation()
    if (files.length === 1 && files[0].type?.startsWith('image/')) setError('visioImage')
    else chooseVisio(files)
  }
  function handleFileDrag(e) {
    if (
      !Array.from(e.dataTransfer?.types ?? []).includes('Files') &&
      !e.dataTransfer?.files?.length
    )
      return
    e.preventDefault()
    e.stopPropagation()
    if (!visioFile && e.type === 'drop') chooseVisio(e.dataTransfer.files)
  }
  async function save() {
    if (busy || warning || !source) return
    stopFlow()
    setBusy(true)
    setError('')
    const finishTransfer = beginDiagramSave(model, viewport.current)
    let saved = false
    try {
      const failure = await onSave(model, source, alt.trim() || automaticAlt(model, t))
      if (failure) setError(failure)
      else saved = true
    } catch {
      setError('failed')
    } finally {
      setBusy(false)
      finishTransfer?.(saved)
    }
  }

  return (
    <div
      className="diagram-shell relative z-[1500]"
      onKeyDown={
        visioFile
          ? (e) => {
              if (e.key !== 'Tab') e.stopPropagation()
              if (e.key === 'Escape') finishImport()
            }
          : shortcut
      }
      onDropCapture={handleFileDrag}
      onDragOverCapture={handleFileDrag}
      onPasteCapture={visioFile ? undefined : handlePaste}
      onClick={(e) => e.stopPropagation()}
      onPointerDownCapture={(e) => {
        if (flow && !e.target.closest('[data-flow-toggle]')) stopFlow()
      }}
      onClickCapture={(e) => {
        if (flow && !e.target.closest('[data-flow-toggle]')) stopFlow()
      }}
      onBlur={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {visioFile ? (
        <VisioImport
          file={visioFile}
          replacing={Boolean(model.nodes.length)}
          onBack={() => finishImport()}
          onAccept={finishImport}
        />
      ) : (
        <Modal
          open
          persistent
          dirty={dirty}
          maxWidth="diagram-dialog"
          title={windowTitle(t(editing ? 'edit' : 'insert'))}
          onClose={onClose}
          footer={
            <>
              {(error || warning) && (
                <span role="alert" className="text-sm text-ui-err">
                  {t(warning || error)}
                </span>
              )}
              {!error && !warning && (
                <input
                  className="diagram-alt"
                  type="text"
                  aria-label={t('alt')}
                  placeholder={t('alt')}
                  title={t('alt')}
                  disabled={busy}
                  value={alt}
                  maxLength={150}
                  onChange={(e) => setAlt(e.target.value)}
                />
              )}
              <button
                type="button"
                className="btn-primary"
                data-testid="diagram-save"
                disabled={busy || !source || Boolean(warning)}
                onClick={save}
              >
                {t(busy ? 'saving' : editing ? 'update' : 'insert')}
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>
                {t('cancel')}
              </button>
            </>
          }
        >
          <fieldset className="diagram-tools" disabled={busy} aria-busy={busy}>
            <div className="diagram-layout">
              <div className="diagram-bar">
                <div
                  {...actionTarget}
                  className="diagram-group"
                  role="group"
                  aria-label={t('actions')}
                >
                  <Action
                    name="undo"
                    disabled={!undo.current.length}
                    onClick={() => travel(undo.current, redo.current)}
                  />
                  <Action
                    name="redo"
                    disabled={!redo.current.length}
                    onClick={() => travel(redo.current, undo.current)}
                  />
                  <Action name="copy" disabled={!item?.type || full} onClick={duplicate} />
                  <Action name="remove" disabled={!item} onClick={remove} />
                  <DiagramMenu
                    key={selected ?? 'canvas'}
                    menu={menu?.id === selected && menu?.model === model ? menu : null}
                    model={model}
                    item={item}
                    close={() => setMenu(null)}
                    edit={() => setEditId(item.id)}
                    update={update}
                    remove={remove}
                    duplicate={duplicate}
                    layer={layer}
                    add={add}
                    full={full}
                    fit={() => zoomTo(1)}
                    undo={undo.current.length ? () => travel(undo.current, redo.current) : null}
                    redo={redo.current.length ? () => travel(redo.current, undo.current) : null}
                  />
                </div>
                {items.length ? (
                  <select
                    aria-label={t('item')}
                    title={t('item')}
                    value={selected ?? ''}
                    onChange={(e) => {
                      const id = Number(e.target.value)
                      select(id)
                      focusCanvas()
                      centerOn(items.find((i) => i.id === id))
                    }}
                  >
                    <option value="" disabled>
                      {t('item')}
                    </option>
                    {items.map((n) => (
                      <option key={n.id} value={n.id}>
                        {itemName(n, t)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    aria-label={t('examples')}
                    value=""
                    onChange={(e) => {
                      const next = starterDiagram(e.target.value, t)
                      commit(next, next.nodes[0]?.id)
                      zoomTo(1)
                      focusCanvas()
                    }}
                  >
                    <option value="" disabled>
                      {t('examples')}
                    </option>
                    <option value="sequence">{t('sequence')}</option>
                    <option value="choice">{t('choice')}</option>
                  </select>
                )}
                <input
                  ref={filePicker}
                  hidden
                  type="file"
                  accept=".vsdx"
                  aria-label={t('visioImport')}
                  onChange={(e) => {
                    chooseVisio(e.target.files)
                    e.target.value = ''
                  }}
                />
                <Action
                  name="visioImport"
                  className="diagram-action diagram-visio"
                  onClick={() => filePicker.current?.click()}
                >
                  <span>Visio</span>
                </Action>
                <div className="diagram-group diagram-view" role="group" aria-label={t('view')}>
                  <Action
                    data-flow-toggle=""
                    name={flow ? 'stopFlow' : 'playFlow'}
                    disabled={!model.edges.some((edge) => edge.end !== 'none')}
                    onClick={toggleFlow}
                  />
                  <Action
                    name="whitePage"
                    aria-pressed={model.background === 'white'}
                    onClick={() => {
                      const next = { ...model }
                      if (next.background === 'white') delete next.background
                      else next.background = 'white'
                      commit(next, selected)
                    }}
                  />
                  <Action name="grid" aria-pressed={grid} onClick={() => setGrid(!grid)} />
                  <Action name="snap" aria-pressed={snap} onClick={() => setSnap(!snap)} />
                  <span className="diagram-divider" />
                  <Action name="zoomOut" disabled={zoom <= 1} onClick={() => zoomTo(zoom - 0.25)} />
                  <button
                    type="button"
                    title={t('fit')}
                    aria-label={t('fit')}
                    className="diagram-action diagram-scale"
                    onClick={() => zoomTo(1)}
                  >
                    {formatPercent(Math.round(zoom * 100))}
                  </button>
                  <Action name="zoomIn" disabled={zoom >= 3} onClick={() => zoomTo(zoom + 0.25)} />
                  <span className="diagram-divider" />
                  <Action
                    name="shortcuts"
                    aria-expanded={showKeys}
                    aria-controls={keysId}
                    onClick={() => setShowKeys(!showKeys)}
                  />
                </div>
              </div>
              <div className="diagram-keys" id={keysId} hidden={!showKeys}>
                {t('keys')} {t('groupHint')} {t('hint')} {t('flowHint')}
              </div>
              {item ? (
                <FormatStrip
                  key={item.id}
                  model={model}
                  item={item}
                  update={update}
                  connect={connect}
                  layer={layer}
                  edit={() => setEditId(item.id)}
                />
              ) : (
                <div className="diagram-strip diagram-guidance">{t('linkHint')}</div>
              )}
              <div className="diagram-workspace">
                <Stencils add={add} full={full} />
                <div className="diagram-fit">
                  <div className="diagram-viewport" ref={viewport}>
                    <DiagramBoard
                      boardLayout={boardLayout}
                      onGroupChange={setGroupCount}
                      playing={Boolean(flow)}
                      {...{
                        model,
                        selected,
                        select,
                        commit,
                        grid,
                        snap,
                        remove,
                        busy,
                        zoom,
                        add,
                        connect,
                        edgeDefaults,
                        editId,
                        setEditId,
                      }}
                      notify={setError}
                      openMenu={setMenu}
                    />
                  </div>
                </div>
              </div>
              <div className="diagram-caption">
                {flow && <DiagramPlayback flow={flow} stop={stopFlow} />}
                <span aria-live="polite">
                  {groupCount && item?.type
                    ? t('groupMove').replace('{n}', groupCount).replace('{id}', item.id)
                    : t(
                        editId || !item
                          ? 'editHint'
                          : item.type
                            ? 'linkHint'
                            : item.route === 'straight'
                              ? 'reconnectHint'
                              : 'movePath',
                      )}
                </span>
              </div>
            </div>
          </fieldset>
        </Modal>
      )}
      {deletion && (
        <Modal
          open
          persistent
          maxWidth="max-w-md"
          title={windowTitle(t('removeShape'))}
          onClose={() => setDeletion(null)}
          footer={
            <>
              <button type="button" className="btn-danger" onClick={deleteSelection}>
                {t('remove')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setDeletion(null)}>
                {t('cancel')}
              </button>
            </>
          }
        >
          <p className="break-words font-semibold">{itemName(deletion.item, t)}</p>
          <p className="mt-2">
            {t('affected')} ({deletion.affected.length})
          </p>
          <ul className="mt-2 list-inside list-disc break-words text-sm">
            {deletion.affected.map((edge) => (
              <li key={edge.id}>{itemName(edge, t)}</li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  )
}
