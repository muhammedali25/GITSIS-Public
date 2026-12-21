import MapContextMenu from '../../docmap/MapContextMenu.jsx'
import ContextActions from '../../ui/ContextActions.jsx'
import { reverseEdge } from './diagramModel.js'
import { reroute } from './DiagramControls.jsx'
import { useDiagramText } from './useDiagramText.js'

export default function DiagramMenu({
  menu,
  model,
  item,
  close,
  edit,
  update,
  remove,
  duplicate,
  layer,
  add,
  full,
  fit,
  undo,
  redo,
}) {
  const t = useDiagramText()
  const action = (key, onSelect, options) => ({ key, label: t(key), onSelect, ...options })
  const actions = []
  if (!item) {
    const insert = (key, type) =>
      action(key, () => add(type, menu?.point), { disabled: full, reason: t('nodeLimit') })
    actions.push(
      insert('addBox', 'box'),
      insert('addDiamond', 'diamond'),
      insert('addText', 'text'),
      insert('addNote', 'note'),
      action('undo', undo, { separatorBefore: true, disabled: !undo }),
      action('redo', redo, { disabled: !redo }),
      action('fit', fit, { separatorBefore: true }),
    )
  } else {
    actions.push(action('write', edit))
    if (item.type) {
      actions.push(
        action('copy', duplicate, { disabled: full, reason: t('nodeLimit') }),
        action('front', () => layer(true), {
          separatorBefore: true,
          disabled: model.nodes.at(-1) === item,
        }),
        action('back', () => layer(false), { disabled: model.nodes[0] === item }),
      )
    } else {
      const straight = item.route === 'straight'
      const blocked = model.edges.some((e) => e.from === item.to && e.to === item.from)
      actions.push(
        action('reverse', () => update(reverseEdge(item)), {
          disabled: blocked,
          reason: t('duplicate'),
        }),
        action(
          straight ? 'makeElbow' : 'makeStraight',
          () => update(reroute(item, straight ? 'elbow' : 'straight')),
          { separatorBefore: true },
        ),
        action(item.dashed ? 'solid' : 'dashed', () => update({ ...item, dashed: !item.dashed })),
      )
      if (item.bends?.length) actions.push(action('resetPath', () => update(reroute(item))))
    }
    actions.push(action('remove', remove, { separatorBefore: true, danger: true }))
  }
  const label = t(!item ? 'canvasMenu' : item.type ? 'nodeMenu' : 'edgeMenu')
  return (
    <>
      <ContextActions label={label} items={actions} testId="diagram-actions" />
      {menu && (
        <MapContextMenu
          label={label}
          items={actions}
          anchor={menu.anchor}
          portalTarget={menu.host}
          onClose={close}
          testId="diagram-menu"
        />
      )}
    </>
  )
}
