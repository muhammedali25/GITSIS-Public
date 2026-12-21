// Edits, undo and saving use the same model as a drawing started from scratch.
export function starterDiagram(key, t) {
  const nodes = [],
    edges = []
  const block = (type, label, x, y, w, h, color) => {
    const id = nodes.length + 1
    nodes.push({ id, type, label: t(label), x, y, w, h, color })
    return id
  }
  const link = (from, to, fromPort, toPort, label, color = 'slate') => {
    edges.push({
      id: nodes.length + edges.length + 1,
      from,
      to,
      fromPort,
      toPort,
      label: label ? t(label) : '',
      color,
    })
  }
  if (key === 'sequence') {
    const sensor = block('parallelogram', 'sensor', 50, 200, 160, 80, 'teal')
    const control = block('rounded', 'controller', 310, 200, 180, 80, 'blue')
    const output = block('box', 'actuator', 590, 200, 160, 80, 'violet')
    link(sensor, control, 'e', 'w')
    link(control, output, 'e', 'w')
  } else if (key === 'choice') {
    const start = block('ellipse', 'start', 50, 110, 140, 60, 'blue')
    const check = block('diamond', 'check', 300, 80, 200, 120, 'amber')
    const apply = block('box', 'apply', 590, 100, 160, 80, 'green')
    const end = block('ellipse', 'finish', 600, 310, 140, 60, 'teal')
    const revise = block('rounded', 'revise', 320, 300, 160, 80, 'orange')
    link(start, check, 'e', 'w')
    link(check, apply, 'e', 'w', 'yes', 'green')
    link(apply, end, 's', 'n')
    link(check, revise, 's', 'n', 'no', 'orange')
    link(revise, start, 'w', 's')
  }
  return { v: 2, layout: 'flow', nodes, edges }
}
