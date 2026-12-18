const empty = []
const noop = () => {}

export function sampleNode(nodes, target) {
  if (typeof target === 'number') return nodes.filter(n => n.kind === 'text')[target]
  return nodes.find(n => (n.requirement?.text_id || n.testCase?.text_id) === target)
}

export function coffeeFrames() {
  return { people: empty, events: empty }
}

export function useCoffeeScene({ documents = empty } = {}) {
  return {
    documents, visible: false, active: false, previewStage: null,
    people: empty, events: empty, story: empty, guest: null, event: null,
    frame: 0, paused: false, saved: null,
    capture: noop, restore: noop, toggle: noop, pause: noop, next: noop,
  }
}
