const empty = []
export const coffeeDemo = () => false
const nodeCode = (n) => n.requirement?.text_id || n.testCase?.text_id
export const sampleNode = (nodes, target) =>
  typeof target === 'number'
    ? nodes.filter((n) => n.kind === 'text')[target]
    : nodes.find((n) => nodeCode(n) === target)
export function useCoffeeScene({ documents = empty }) {
  return { documents, people: empty, visible: false, active: false, guest: null, previewStage: null }
}
